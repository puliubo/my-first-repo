/**
 * 雅之美快递打单与轻量 ERP · 核心业务规则（零依赖，Node / 浏览器通用）
 * 遵循 PRD V1.0：三维 SKU、7.1 统计输出、7.2 库存预占与扣减、7.3 代工结算
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.YZ_ERP = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SHAPES = ['细狗', '长椭', '中椭', '中长梯', '短梯', '长梯', '短椭', '中方', '短方'];
  const SIZES = ['XS', 'S', 'M', 'L'];
  const ORDER_FLOW = ['待审核', '待拣货', '待打单', '已发货', '已完成'];
  const EXCEPTION_STATES = ['面单失败', '已取消', '退货中', '作废待处理'];
  const ALL_STATES = ORDER_FLOW.concat(EXCEPTION_STATES);
  const ROLES = ['系统管理员', '打单员', '仓管', '财务', '管理者'];
  const PERMISSIONS = {
    '系统管理员': ['*'],
    '打单员': ['order.view', 'order.audit', 'waybill.submit', 'waybill.print', 'waybill.cancel', 'stats.view', 'stock.view'],
    '仓管': ['stock.view', 'stock.in', 'stock.out', 'stock.check', 'stock.warn', 'order.view', 'stats.view', 'subcontract.view'],
    '财务': ['finance.view', 'finance.receipt', 'finance.payment', 'subcontract.view', 'subcontract.material', 'order.view', 'stats.view'],
    '管理者': ['*.view', 'stats.view', 'feishu.sync', 'export']
  };

  const collator = typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator('zh-CN', { sensitivity: 'base' }) : null;
  const ANCHORS = [
    ['A', '阿'], ['B', '八'], ['C', '擦'], ['D', '搭'], ['E', '蛾'], ['F', '发'], ['G', '噶'],
    ['H', '哈'], ['J', '击'], ['K', '喀'], ['L', '垃'], ['M', '妈'], ['N', '拿'], ['O', '哦'],
    ['P', '啪'], ['Q', '期'], ['R', '然'], ['S', '撒'], ['T', '塌'], ['W', '挖'], ['X', '夕'],
    ['Y', '压'], ['Z', '匝']
  ];
  function firstLetter(str) {
    const s = String(str || '').trim();
    for (const ch of s) {
      if (/[a-z]/i.test(ch)) return ch.toUpperCase();
      if (/[\u4e00-\u9fa5]/.test(ch)) {
        if (!collator) return '#';
        for (let i = ANCHORS.length - 1; i >= 0; i--) {
          if (collator.compare(ch, ANCHORS[i][1]) >= 0) return ANCHORS[i][0];
        }
        return '#';
      }
    }
    return '#';
  }
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const money = (n) => Number((Number(n || 0) + Number.EPSILON).toFixed(2));
  const round2 = money;
  const skuKey = (code, shape, size) => `${code}|${shape}|${size}`;
  const parseSku = (k) => { const [code, shape, size] = String(k).split('|'); return { code, shape, size }; };

  function emptyERP() {
    return {
      goods: [],
      stock: {},
      stockLogs: [],
      suppliers: [],
      subcontracts: [],
      materialFees: [],
      customers: [],
      receivables: [],
      payments: [],
      expressTasks: [],
      apiLogs: [],
      opLogs: [],
      users: [
        { id: 'u_admin', name: '管理员', role: '系统管理员', active: true },
        { id: 'u_print', name: '打单员', role: '打单员', active: true },
        { id: 'u_keeper', name: '仓管', role: '仓管', active: true },
        { id: 'u_finance', name: '财务', role: '财务', active: true }
      ],
      currentUser: 'u_admin',
      settings: {
        shapes: SHAPES.slice(), sizes: SIZES.slice(),
        warningThreshold: 0, batchLimit: 100,
        feishu: { appId: '', appSecret: '', spreadsheetToken: '', sheetId: '库存汇总', enabled: false, lastSyncAt: 0, lastResult: '' }
      }
    };
  }

  function ensureERP(state) {
    if (!state) state = {};
    if (!state.erp) {
      // 兼容传入 ERP 数据对象本身（含 goods/stock 等）与外层 state（含 state.erp）
      if (state.goods || state.stock || state.users) {
        const copy = Object.assign({}, state);
        delete copy.erp;
        state.erp = copy;
      }
      else state.erp = emptyERP();
    }
    const e = state.erp, d = emptyERP();
    for (const k of Object.keys(d)) if (e[k] === undefined) e[k] = d[k];
    e.settings = Object.assign({}, d.settings, e.settings || {});
    e.settings.feishu = Object.assign({}, d.settings.feishu, e.settings.feishu || {});
    if (!Array.isArray(e.settings.shapes) || !e.settings.shapes.length) e.settings.shapes = SHAPES.slice();
    if (!Array.isArray(e.settings.sizes) || !e.settings.sizes.length) e.settings.sizes = SIZES.slice();
    if (!Array.isArray(e.users) || !e.users.length) e.users = d.users;
    return e;
  }

  function activeShapes(e) { return SHAPES.filter(s => (e.settings.shapes || SHAPES).includes(s)); }
  function activeSizes(e) { return SIZES.filter(s => (e.settings.sizes || SIZES).includes(s)); }
  function stockOf(e, code, shape, size) {
    const k = skuKey(code, shape, size);
    return e.stock[k] || { qty: 0, locked: 0, inTransit: 0 };
  }
  function available(e, code, shape, size) {
    const s = stockOf(e, code, shape, size);
    return Math.max(0, s.qty - s.locked);
  }
  function addLog(e, type, data) {
    const arr = e[type];
    if (!Array.isArray(arr)) return;
    arr.unshift(Object.assign({ id: uid('l'), time: Date.now(), timeISO: new Date().toISOString() }, data));
    if (arr.length > 5000) arr.length = 5000;
  }
  function opLog(e, state, action, object, result, detail) {
    const u = (e.users || []).find(x => x.id === e.currentUser) || { name: '系统', role: '' };
    addLog(e, 'opLogs', { operator: u.name, role: u.role, action, object, result: result || '成功', detail: detail || '' });
    if (state && typeof state.onChange === 'function') state.onChange();
  }

  /* ---------------- 商品与动态 SKU ---------------- */
  function cleanGoodsName(name) {
    // 去除冗余描述文字：括号说明、规格修饰，保留编号后的主款式名
    return String(name || '').replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, ' ').trim();
  }
  function saveGoods(e, state, g) {
    const code = String(g.code || '').trim();
    const name = String(g.name || '').trim();
    if (!code || !name) throw new Error('货号与商品名称必填');
    const exists = e.goods.find(x => x.code === code && x.id !== g.id);
    if (exists) throw new Error('货号 ' + code + ' 已存在');
    const shapes = (g.shapes || []).filter(s => SHAPES.includes(s));
    const sizes = (g.sizes || []).filter(s => SIZES.includes(s));
    if (!shapes.length || !sizes.length) throw new Error('请至少启用 1 个甲型与 1 个尺码');
    const rec = {
      id: g.id || uid('g'), code, name, pinyin: firstLetter(name),
      category: g.category || '', costPrice: money(g.costPrice), retailPrice: money(g.retailPrice),
      wholesalePrice: money(g.wholesalePrice), status: g.status || '在售', remark: g.remark || '',
      shapes, sizes, createdAt: g.createdAt || Date.now()
    };
    const idx = e.goods.findIndex(x => x.id === rec.id);
    if (idx >= 0) e.goods[idx] = rec; else e.goods.unshift(rec);
    opLog(e, state, idx >= 0 ? '修改商品' : '新增商品', code + ' ' + name, '成功', `甲型 ${shapes.join('/')} · 尺码 ${sizes.join('/')}`);
    return rec;
  }
  function deleteGoods(e, state, id) {
    const g = e.goods.find(x => x.id === id);
    if (!g) throw new Error('商品不存在');
    const used = Object.keys(e.stock).filter(k => k.startsWith(g.code + '|') && e.stock[k].qty !== 0);
    if (used.length) throw new Error('该商品仍有库存，不能删除');
    e.goods = e.goods.filter(x => x.id !== id);
    opLog(e, state, '删除商品', g.code + ' ' + g.name);
    return true;
  }
  function skuMatrix(e, code) {
    const g = e.goods.find(x => x.code === code);
    if (!g) return [];
    const out = [];
    for (const shape of activeShapes(e)) {
      if (!g.shapes.includes(shape)) continue;
      for (const size of activeSizes(e)) {
        if (!g.sizes.includes(size)) continue;
        const k = skuKey(code, shape, size);
        const s = e.stock[k] || { qty: 0, locked: 0, inTransit: 0 };
        out.push({ code, name: g.name, pinyin: g.pinyin, shape, size, key: k, qty: s.qty, locked: s.locked, inTransit: s.inTransit || 0, available: Math.max(0, s.qty - s.locked) });
      }
    }
    return out;
  }
  function allSkuRows(e, hideZero) {
    const rows = [];
    for (const g of e.goods) {
      for (const r of skuMatrix(e, g.code)) {
        if (hideZero && r.qty === 0 && r.locked === 0 && r.inTransit === 0) continue;
        rows.push(r);
      }
    }
    return rows;
  }

  /* ---------------- 库存流水与变动（串行事务） ---------------- */
  function stockChange(e, state, { code, shape, size, changeType, qty, sourceNo, operator, lockDelta, inTransitDelta }) {
    const g = e.goods.find(x => x.code === code);
    if (!g) throw new Error('商品不存在：' + code);
    const k = skuKey(code, shape, size);
    const cur = e.stock[k] || { qty: 0, locked: 0, inTransit: 0 };
    const before = cur.qty;
    cur.qty = Math.max(0, cur.qty + (qty || 0));
    cur.locked = Math.max(0, cur.locked + (lockDelta || 0));
    cur.inTransit = Math.max(0, cur.inTransit + (inTransitDelta || 0));
    if (!sourceNo) throw new Error('库存变动必须有来源单据号');
    e.stock[k] = cur;
    addLog(e, 'stockLogs', {
      sku: k, code, name: g.name, shape, size, changeType,
      qty: qty || 0, lockDelta: lockDelta || 0,
      beforeQty: before, afterQty: cur.qty, locked: cur.locked,
      sourceNo, operator: operator || currentUserName(e), note: ''
    });
    if (state && typeof state.onChange === 'function') state.onChange();
    return cur;
  }
  function currentUserName(e) { return ((e.users || []).find(x => x.id === e.currentUser) || { name: '系统' }).name; }

  function inbound(e, state, body) {
    const { code, shape, size, qty, sourceNo, type, operator } = body;
    const n = Math.floor(Number(qty));
    if (!code || !shape || !size || !(n > 0)) throw new Error('入库商品、甲型、尺码与数量必填且数量须大于 0');
    if (!sourceNo) throw new Error('入库必须填写来源单据号');
    const t = type || '代工回货';
    stockChange(e, state, { code, shape, size, changeType: t, qty: n, sourceNo, operator, inTransitDelta: t === '代工回货' ? -n : 0 });
    opLog(e, state, '入库登记', `${code} ${shape} ${size} ×${n}`, '成功', `${t} · 单据 ${sourceNo}`);
    return stockOf(e, code, shape, size);
  }
  function outbound(e, state, body) {
    const { code, shape, size, qty, sourceNo, type, operator } = body;
    const n = Math.floor(Number(qty));
    if (!code || !shape || !size || !(n > 0)) throw new Error('出库商品、甲型、尺码与数量必填且数量须大于 0');
    if (!sourceNo) throw new Error('出库必须填写来源单据号');
    if (available(e, code, shape, size) < n) throw new Error(`可用库存不足：${code} ${shape} ${size} 可用 ${available(e, code, shape, size)}，需要 ${n}`);
    stockChange(e, state, { code, shape, size, changeType: type || '样品出库', qty: -n, sourceNo, operator });
    opLog(e, state, '出库登记', `${code} ${shape} ${size} ×${n}`, '成功', `${type || '样品出库'} · 单据 ${sourceNo}`);
    return stockOf(e, code, shape, size);
  }
  function stocktaking(e, state, body) {
    const { code, shape, size, actual, sourceNo, operator } = body;
    const n = Math.floor(Number(actual));
    if (!code || !shape || !size || n < 0) throw new Error('盘点数据不完整');
    if (!sourceNo) throw new Error('盘点必须填写盘点单号');
    const cur = stockOf(e, code, shape, size);
    const diff = n - cur.qty;
    if (!diff) return { diff: 0 };
    stockChange(e, state, { code, shape, size, changeType: diff > 0 ? '盘盈' : '盘亏', qty: diff, sourceNo, operator });
    opLog(e, state, '库存盘点', `${code} ${shape} ${size}`, '成功', `实盘 ${n}，差异 ${diff > 0 ? '+' : ''}${diff} · ${sourceNo}`);
    return { diff, before: cur.qty, after: n };
  }

  /* ---------------- 订单校验与状态流转 ---------------- */
  function validateOrder(e, o) {
    const errors = [], warnings = [];
    if (!o.name || !String(o.name).trim()) errors.push('收件人姓名缺失');
    const phone = String(o.fullPhone || o.phone || '').replace(/\D/g, '');
    if (!/^1\d{10}$/.test(phone)) errors.push('手机号格式不正确（需 11 位）');
    const addr = [o.province, o.city, o.address].filter(Boolean).join(' ');
    if (!o.province || !o.city) warnings.push('地址缺少省/市，可能导致快递提交失败');
    if (!o.address || String(o.address).trim().length < 4) errors.push('详细地址缺失或过短');
    const items = o.items || [];
    if (!items.length) {
      warnings.push('无商品明细（按整单发货处理）');
    } else {
      for (const it of items) {
        const g = e.goods.find(x => x.code === it.code);
        if (!g) { errors.push(`商品货号不存在：${it.code}`); continue; }
        if (!g.shapes.includes(it.shape)) errors.push(`${it.code} 未启用甲型「${it.shape}」`);
        if (!g.sizes.includes(it.size)) errors.push(`${it.code} 未启用尺码「${it.size}」`);
        if (!(Number(it.qty) > 0) || Number(it.qty) % 1 !== 0) errors.push(`${it.code} 数量须为正整数`);
      }
    }
    return { level: errors.length ? '错误' : warnings.length ? '警告' : '通过', errors, warnings };
  }

  function lockOrderItems(e, state, order, delta) {
    const items = order.items || [];
    for (const it of items) {
      const n = Math.floor(Number(it.qty)) * delta;
      if (!n) continue;
      const cur = available(e, it.code, it.shape, it.size);
      if (delta > 0 && cur < Math.floor(Number(it.qty))) {
        // 库存不足不拦截审核/流转：按当前可用量预占并记录缺口，允许后续补货或直接打单
        const lockQty = Math.max(0, Math.floor(cur));
        if (lockQty > 0) {
          stockChange(e, state, {
            code: it.code, shape: it.shape, size: it.size,
            changeType: '订单预占', qty: 0, lockDelta: lockQty,
            sourceNo: order.orderNo, operator: currentUserName(e)
          });
        }
        opLog(e, state, '库存不足提示（不拦截）', order.orderNo, '警告', `${it.code} ${it.shape} ${it.size} 可用 ${cur}，需要 ${it.qty}，缺口 ${Math.floor(Number(it.qty)) - cur}，已免审放行`);
        continue;
      }
      const changeQty = delta < 0 ? -Math.min(-n, stockOf(e, it.code, it.shape, it.size).locked) : n;
      stockChange(e, state, {
        code: it.code, shape: it.shape, size: it.size,
        changeType: delta > 0 ? '订单预占' : '释放预占', qty: 0, lockDelta: changeQty,
        sourceNo: order.orderNo, operator: currentUserName(e)
      });
    }
  }

  function erpStatusOf(o) {
    if (o.erpStatus && ALL_STATES.includes(o.erpStatus)) return o.erpStatus;
    return o.status === 'shipped' ? '已发货' : o.status === 'printed' ? '待打单'
      : o.status === 'pending' ? '待打单' : o.status === 'cancelled' ? '已取消' : '待审核';
  }
  function setOrderStatus(o, to) {
    o.erpStatus = to;
    o.status = to === '已发货' || to === '已完成' || to === '退货中' ? 'shipped'
      : to === '已取消' || to === '作废待处理' ? 'cancelled'
      : to === '待审核' || to === '待拣货' ? 'pending' : 'pending';
    if (to === '已发货') o.printedAt = o.printedAt || Date.now();
  }

  function transitionOrder(e, state, orderNo, to, extra) {
    const o = (state.orders || []).find(x => x.orderNo === orderNo);
    if (!o) throw new Error('订单不存在：' + orderNo);
    const from = erpStatusOf(o);
    const allowed = {
      '待审核': ['待拣货', '已取消'],
      '待拣货': ['待打单', '待审核'],
      '待打单': ['已发货', '待拣货', '已取消'],
      '已发货': ['已完成', '退货中'],
      '已完成': ['退货中'],
      '面单失败': ['待打单', '已取消'],
      '已取消': [], '退货中': ['已完成'], '作废待处理': ['待打单', '已取消']
    };
    if (!(allowed[from] || []).includes(to)) throw new Error(`状态不允许从「${from}」流转到「${to}」`);
    if (to === '待拣货') {
      const v = validateOrder(e, o);
      if (v.errors.length) throw new Error('订单校验未通过：' + v.errors.join('；'));
      try { lockOrderItems(e, state, o, 1); }
      catch (err) {
        o.failReason = err.message;
        opLog(e, state, '订单预占库存失败', orderNo, '失败', err.message);
        throw err;
      }
      o.locked = 1;
      o.validatedAt = Date.now();
    }
    if (to === '已取消' && o.locked) { lockOrderItems(e, state, o, -1); o.locked = 0; }
    setOrderStatus(o, to);
    o.statusHistory = o.statusHistory || [];
    o.statusHistory.push({ from, to, at: Date.now(), operator: currentUserName(e) });
    if (to === '已发货') o.shippedAt = Date.now();
    if (extra && extra.waybill) o.waybill = extra.waybill;
    opLog(e, state, '订单状态变更', orderNo, '成功', `${from} → ${to}`);
    return o;
  }

  /* ---------------- 打单与库存联动 ---------------- */
  function recordApiLog(e, state, data) {
    addLog(e, 'apiLogs', Object.assign({ operator: currentUserName(e) }, data));
    if (state && typeof state.onChange === 'function') state.onChange();
  }
  function markPrinted(e, state, orderNo, waybill, info) {
    const o = (state.orders || []).find(x => x.orderNo === orderNo);
    if (!o) throw new Error('订单不存在：' + orderNo);
    let task = (e.expressTasks || []).find(t => t.orderNo === orderNo && t.status !== '已作废');
    const isReprint = !!(task && task.printCount > 0);
    if (!task) {
      task = { id: uid('t'), orderNo, carrier: o.carrier, waybill, printCount: 0, status: '待打印', failReason: '', createdAt: Date.now(), lastPrintAt: 0 };
      e.expressTasks.unshift(task);
    }
    task.printCount += 1;
    task.lastPrintAt = Date.now();
    task.waybill = waybill || task.waybill;
    task.status = '已打印';
    task.failReason = '';
    o.waybill = task.waybill;
    o.printedAt = Date.now();
    o.printCount = task.printCount;
    if (!isReprint) {
      // 首次打印成功：扣减实际库存、释放预占、生成出库流水与销售应收
      const items = o.items || [];
      for (const it of items) {
        const st = stockOf(e, it.code, it.shape, it.size);
        const n = Math.floor(Number(it.qty));
        if (!(n > 0)) continue;
        // 库存不足不阻断打印：扣减现有实际库存并释放对应预占，缺口记入日志
        const relLock = Math.min(st.locked, n);
        const deduct = Math.min(st.qty, n);
        if (deduct > 0 || relLock > 0) {
          stockChange(e, state, {
            code: it.code, shape: it.shape, size: it.size, changeType: '订单发货',
            qty: -deduct, lockDelta: -relLock, sourceNo: orderNo, operator: currentUserName(e)
          });
        }
        if (deduct < n) {
          opLog(e, state, '发货库存缺口提示（已放行）', orderNo, '警告', `${it.code} ${it.shape} ${it.size} 需要 ${n}，实扣 ${deduct}，缺口 ${n - deduct}`);
        }
      }
      o.locked = 0;
      const beforeStatus = erpStatusOf(o);
      if (!['已发货', '已完成'].includes(beforeStatus)) {
        setOrderStatus(o, '已发货');
        o.statusHistory = o.statusHistory || [];
        o.statusHistory.push({ from: beforeStatus, to: '已发货', at: Date.now(), operator: currentUserName(e) });
        o.shippedAt = Date.now();
      }
      const amount = money((items.length ? items.reduce((s, it) => s + Number(it.qty) * Number(it.price || 0), 0) : Number(o.amount || 0)));
      if (amount > 0 && !e.receivables.some(r => r.orderNo === orderNo)) {
        e.receivables.unshift({
          id: uid('r'), customer: o.customer || o.platform || '电商订单', orderNo,
          amount, paidAmount: 0, date: Date.now(), status: '未收'
        });
      }
      opLog(e, state, '面单打印成功', orderNo, '成功', `运单号 ${o.waybill || '—'} · 扣减 ${items.length} 条 SKU 明细`);
    } else {
      opLog(e, state, '补打面单', orderNo, '成功', `第 ${task.printCount} 次打印 · 不重复扣库存、不重复提交接口`);
    }
    if (info) recordApiLog(e, state, Object.assign({ apiType: 'print', orderNo, carrier: o.carrier, responseCode: 'OK', message: isReprint ? '补打' : '首次打印并扣减库存' }, info));
    return { task, isReprint, order: o };
  }
  function markFailed(e, state, orderNo, reason, info) {
    const o = (state.orders || []).find(x => x.orderNo === orderNo);
    if (o) { setOrderStatus(o, '面单失败'); o.failReason = String(reason || '未知错误'); }
    let task = e.expressTasks.find(t => t.orderNo === orderNo && t.status !== '已作废');
    if (!task) { task = { id: uid('t'), orderNo, carrier: o?.carrier, waybill: o?.waybill || '', printCount: 0, status: '面单失败', failReason: '', createdAt: Date.now() }; e.expressTasks.unshift(task); }
    task.status = '面单失败'; task.failReason = String(reason || '未知错误');
    recordApiLog(e, state, Object.assign({ apiType: 'submit', orderNo, carrier: o?.carrier, responseCode: 'FAIL', message: String(reason || '') }, info || {}));
    opLog(e, state, '面单提交失败', orderNo, '失败', String(reason || ''));
    return task;
  }
  function cancelWaybill(e, state, orderNo, reason) {
    const o = (state.orders || []).find(x => x.orderNo === orderNo);
    if (!o) throw new Error('订单不存在');
    const task = e.expressTasks.find(t => t.orderNo === orderNo && t.status !== '已作废');
    if (!task) throw new Error('未找到有效面单任务');
    const oldWaybill = task.waybill || o.waybill;
    task.status = '已作废';
    task.cancelReason = reason || '人工取消';
    o.canceledWaybill = oldWaybill;
    o.waybill = '';
    // 若已发货扣减，则按退货入库回补；否则释放预占
    for (const it of (o.items || [])) {
      const n = Math.floor(Number(it.qty));
      const st = stockOf(e, it.code, it.shape, it.size);
      if (st.locked >= n) {
        stockChange(e, state, { code: it.code, shape: it.shape, size: it.size, changeType: '释放预占', qty: 0, lockDelta: -n, sourceNo: orderNo + '-CANCEL' });
      } else if (['已发货', '已完成'].includes(erpStatusOf(o))) {
        stockChange(e, state, { code: it.code, shape: it.shape, size: it.size, changeType: '退货入库', qty: n, sourceNo: orderNo + '-CANCEL' });
      }
    }
    e.receivables = e.receivables.filter(r => r.orderNo !== orderNo);
    setOrderStatus(o, '已取消');
    opLog(e, state, '取消面单', orderNo, '成功', `作废运单 ${oldWaybill || '—'} · 库存回滚`);
    return { ok: true, canceledWaybill: oldWaybill };
  }

  /* ---------------- 7.1 统计输出规则 ---------------- */
  function cleanCode(code) { return String(code || '').trim(); }
  function buildStats(e, state, { source, date, mode } = {}) {
    const map = new Map(); // key: code|shape|size -> qty
    const order = [];
    const add = (code, shape, size, qty) => {
      const n = Math.floor(Number(qty) || 0);
      if (n <= 0) return;
      const k = skuKey(code, shape, size);
      if (!map.has(k)) { map.set(k, 0); order.push(k); }
      map.set(k, map.get(k) + n);
    };
    if (source === 'stock') {
      for (const g of e.goods) {
        for (const r of skuMatrix(e, g.code)) add(r.code, r.shape, r.size, r.qty);
      }
    } else {
      const day = date ? new Date(date).toDateString() : null;
      for (const o of ((state && state.orders) || [])) {
        if (!['已发货', '已完成'].includes(erpStatusOf(o))) continue;
        if (day && o.shippedAt && new Date(o.shippedAt).toDateString() !== day) continue;
        for (const it of (o.items || [])) add(it.code, it.shape, it.size, it.qty);
      }
    }
    const byCode = new Map();
    for (const k of order) {
      const { code } = parseSku(k);
      if (!byCode.has(code)) byCode.set(code, new Map());
      byCode.get(code).set(k, map.get(k));
    }
    const lines = [];
    const entries = Array.from(byCode.entries());
    entries.forEach(([code, skuMap], gi) => {
      const g = e.goods.find(x => x.code === code);
      if (gi > 0) lines.push('');
      // 商品名在编号之后，去除冗余描述文字
      lines.push(`${cleanCode(code)} ${cleanGoodsName(g ? g.name : code)}`);
      for (const shape of activeShapes(e)) {
        const row = [];
        for (const size of activeSizes(e)) {
          const q = skuMap.get(skuKey(code, shape, size)) || 0;
          if (q > 0) row.push({ size, q });
        }
        if (!row.length) continue;
        if (mode === 'byShape') {
          lines.push(`${shape} ${row.map(x => `${x.size} ${x.q}`).join('  ')}`);
        } else {
          for (const x of row) lines.push(`${shape} ${x.size} ${x.q}`);
        }
      }
    });
    return lines.join('\n');
  }
  /* ---------------- 代工回货与结算（7.3） ---------------- */
  function saveSubcontract(e, state, body) {
    const supplier = e.suppliers.find(s => s.id === body.supplierId || s.name === body.supplierName);
    if (!supplier) throw new Error('请先维护代工方档案');
    const g = e.goods.find(x => x.code === body.code);
    if (!g) throw new Error('商品货号不存在：' + body.code);
    const date = String(body.date || new Date().toISOString().slice(0, 10));
    const price = money(body.unitPrice);
    if (!(price >= 0)) throw new Error('单价不能为负');
    const items = (body.items || []).filter(it => it.shape && it.size && Number(it.qty) > 0);
    if (!items.length) throw new Error('请至少录入一条甲型尺码明细');
    let rec = e.subcontracts.find(x => x.supplierId === supplier.id && x.code === body.code && x.date === date);
    if (!rec) {
      rec = { id: uid('sub'), supplierId: supplier.id, supplierName: supplier.name, code: body.code, name: g.name, date, unitPrice: price, items: [], amount: 0, materialAmount: 0, paidAmount: 0, createdAt: Date.now() };
      e.subcontracts.unshift(rec);
    } else {
      rec.unitPrice = price; // 回货时点单价固化到本行
    }
    for (const it of items) {
      if (!g.shapes.includes(it.shape) || !g.sizes.includes(it.size)) throw new Error(`${body.code} 未启用 ${it.shape} ${it.size}`);
      const qty = Math.floor(Number(it.qty));
      const found = rec.items.find(x => x.shape === it.shape && x.size === it.size);
      if (found) found.qty += qty; else rec.items.push({ shape: it.shape, size: it.size, qty });
      stockChange(e, state, {
        code: body.code, shape: it.shape, size: it.size, changeType: '代工回货',
        qty, sourceNo: rec.id, inTransitDelta: -qty, operator: currentUserName(e)
      });
    }
    rec.amount = money(rec.items.reduce((s, it) => s + it.qty * rec.unitPrice, 0));
    syncPayable(e, rec);
    opLog(e, state, '代工回货登记', `${supplier.name} · ${body.code}`, '成功', `${date} · 单价 ${rec.unitPrice} · 金额 ${rec.amount}`);
    return rec;
  }
  function syncPayable(e, rec) {
    let p = e.payments.find(x => x.subId === rec.id);
    if (!p) { p = { id: uid('pay'), supplierId: rec.supplierId, supplierName: rec.supplierName, subId: rec.id, paidAmount: 0, note: '' }; e.payments.unshift(p); }
    p.amount = rec.amount;
    p.materialAmount = rec.materialAmount;
    p.settleAmount = money(rec.amount - rec.materialAmount);
    p.status = p.paidAmount >= p.settleAmount && p.settleAmount > 0 ? '已结清' : '待结算';
    return p;
  }
  function addMaterialFee(e, state, body) {
    const supplier = e.suppliers.find(s => s.id === body.supplierId);
    if (!supplier) throw new Error('代工方不存在');
    const amount = money(body.amount);
    if (!(amount > 0)) throw new Error('材料款金额须大于 0');
    e.materialFees.unshift({ id: uid('mf'), supplierId: supplier.id, supplierName: supplier.name, date: Date.now(), amount, note: body.note || '' });
    // 材料款按代工方汇总，扣减该代工方最早未结清的应付款
    const list = e.payments.filter(p => p.supplierId === supplier.id).sort((a, b) => (a.settleAmount - a.paidAmount) > (b.settleAmount - b.paidAmount) ? -1 : 1);
    let remain = supplierMaterialTotal(e, supplier.id);
    for (const p of list) {
      const target = Math.min(remain, Math.max(0, p.amount));
      p.materialAmount = money(target);
      p.settleAmount = money(p.amount - p.materialAmount);
      p.status = p.paidAmount >= p.settleAmount && p.settleAmount > 0 ? '已结清' : '待结算';
      remain -= target;
    }
    opLog(e, state, '登记待收款材料款', supplier.name, '成功', `¥${amount}`);
    return { ok: true, materialTotal: supplierMaterialTotal(e, supplier.id) };
  }
  function supplierMaterialTotal(e, supplierId) {
    return money((e.materialFees || []).filter(x => x.supplierId === supplierId).reduce((s, x) => s + Number(x.amount || 0), 0));
  }
  function supplierSettlement(e, supplierId) {
    const rows = e.payments.filter(p => p.supplierId === supplierId);
    const amount = money(rows.reduce((s, p) => s + Number(p.amount || 0), 0));
    const material = supplierMaterialTotal(e, supplierId);
    const paid = money(rows.reduce((s, p) => s + Number(p.paidAmount || 0), 0));
    return { amount, material, paid, due: money(amount - material - paid), settleFormula: money(amount - material) };
  }
  function paySupplier(e, state, body) {
    const p = e.payments.find(x => x.id === body.payId);
    if (!p) throw new Error('应付记录不存在');
    const n = money(body.amount);
    if (!(n > 0)) throw new Error('付款金额须大于 0');
    p.paidAmount = money(Number(p.paidAmount || 0) + n);
    p.status = p.paidAmount >= p.settleAmount && p.settleAmount > 0 ? '已结清' : '待结算';
    opLog(e, state, '登记代工付款', p.supplierName, '成功', `¥${n}`);
    return p;
  }
  function receiveCustomer(e, state, body) {
    const r = e.receivables.find(x => x.id === body.recId);
    if (!r) throw new Error('应收记录不存在');
    const n = money(body.amount);
    if (!(n > 0)) throw new Error('收款金额须大于 0');
    r.paidAmount = money(Number(r.paidAmount || 0) + n);
    r.status = r.paidAmount >= r.amount ? '已结清' : '部分收款';
    opLog(e, state, '登记客户收款', r.customer + ' · ' + r.orderNo, '成功', `¥${n}`);
    return r;
  }

  /* ---------------- 飞书同步适配层 ---------------- */
  async function syncFeishu(e, state, payload) {
    const cfg = e.settings.feishu;
    if (!cfg.appId || !cfg.appSecret || !cfg.spreadsheetToken) {
      const msg = '未配置飞书应用凭证或表格 Token；可先使用「导出飞书粘贴文本」';
      cfg.lastResult = msg;
      return { ok: false, error: msg };
    }
    try {
      const tokenRes = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app_id: cfg.appId, app_secret: cfg.appSecret })
      });
      const tk = await tokenRes.json();
      if (tk.code !== 0) throw new Error(tk.msg || '获取飞书 token 失败');
      const values = payload || [['款式', '甲型', '尺码', '数量', '可用', '预占']].concat(
        allSkuRows(e, true).map(r => [r.code + ' ' + r.name, r.shape, r.size, r.qty, r.available, r.locked])
      );
      const updateRes = await fetch(`https://open.feishu.cn/open-apis/sheets/v2/spreadsheets/${cfg.spreadsheetToken}/values_batch_update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk.tenant_access_token },
        body: JSON.stringify({ valueRanges: [{ range: `${cfg.sheetId}!A1:F${values.length}`, values }] })
      });
      const ur = await updateRes.json();
      if (ur.code !== 0) throw new Error(ur.msg || '飞书写入失败');
      cfg.lastSyncAt = Date.now(); cfg.lastResult = '同步成功，整表覆盖 ' + values.length + ' 行';
      opLog(e, state, '飞书表格整表覆盖同步', cfg.spreadsheetToken, '成功', cfg.lastResult);
      return { ok: true, rows: values.length };
    } catch (err) {
      cfg.lastResult = '同步失败：' + err.message;
      opLog(e, state, '飞书表格同步', cfg.spreadsheetToken, '失败', err.message);
      return { ok: false, error: err.message };
    }
  }

  return {
    SHAPES, SIZES, ORDER_FLOW, EXCEPTION_STATES, ALL_STATES, ROLES, PERMISSIONS,
    emptyERP, ensureERP, firstLetter, money, skuKey, parseSku, cleanGoodsName,
    activeShapes, activeSizes, stockOf, available, skuMatrix, allSkuRows,
    erpStatusOf, setOrderStatus,
    saveGoods, deleteGoods, stockChange, inbound, outbound, stocktaking,
    validateOrder, transitionOrder, lockOrderItems,
    recordApiLog, markPrinted, markFailed, cancelWaybill,
    buildStats,
    saveSubcontract, syncPayable, addMaterialFee, supplierMaterialTotal, supplierSettlement, paySupplier, receiveCustomer,
    syncFeishu, opLog, addLog, currentUserName
  };
});
