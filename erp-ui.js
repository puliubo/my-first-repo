/**
 * 雅之美快递打单与轻量 ERP · 前端界面模块
 * 依赖宿主页面：$, $$, esc, toast, openModal, closeModal, save, persist, renderAll, orders, settings, KEYS
 */
(function () {
  'use strict';
  const E = window.YZ_ERP;
  let ERP = null;
  let ONLINE = false;
  let UI = {
    goodsQ: '', stockQ: '', stockHideZero: true, stockTab: 'matrix',
    statsSource: 'shipped', statsMode: 'line', statsDate: '', statsLetter: '',
    subTab: 'list', finTab: 'receivable', sysTab: 'oplogs',
    selGoods: '', partnerTab: 'suppliers'
  };
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (ts) => ts ? new Date(ts).toLocaleString('zh-CN', { hour12: false }) : '—';
  const fmtD = (ts) => ts ? new Date(ts).toLocaleDateString('zh-CN') : '—';
  const fmtMoney = (n) => '¥' + Number(n || 0).toFixed(2);
  const pill = (txt, cls) => `<span class="badge ${cls || ''}">${esc(txt)}</span>`;
  const statusCls = (s) => s === '已发货' || s === '已完成' ? 'badge-shipped' : s === '面单失败' || s === '已取消' || s === '作废待处理' ? 'badge-pending' : 'badge-printed';

  function state() { return ERP; }
  function setOnline(v) { ONLINE = !!v; }
  function applyServerERP(data) {
    if (!data) return;
    ERP = E.ensureERP(data);
    save(KEYS.erp, ERP);
  }
  function init() {
    ERP = E.ensureERP(save ? (load(KEYS.erp, null) || { orders: [] }) : { orders: [] });
    if (!ERP.demoLoaded && !ERP.goods.length && !ERP._demoDismissed) {
      localAction({ action: 'loadDemo' });
      toast('已载入雅之美示例主数据，可在「系统管理」清空', 'ok');
    }
    return ERP;
  }
  function currentState() { return { orders: window.__getOrders ? window.__getOrders() : [], onChange: () => {} }; }

  function localAction(body) {
    const s = currentState(), e = ERP;
    const op = (act, obj, res, det) => E.opLog(e, s, act, obj, res, det);
    switch (body.action) {
      case 'loadDemo': {
        if (!e.suppliers.length) e.suppliers.push(
          { id: 'sup1', name: '昆山精工甲片厂', contact: '王经理', phone: '13800002222', settleCycle: '月结', status: '合作中' },
          { id: 'sup2', name: '义乌美宸代工', contact: '李经理', phone: '13900003333', settleCycle: '半月结', status: '合作中' }
        );
        if (!e.customers.length) e.customers.push(
          { id: 'cus1', name: '抖音旗舰店', channel: '电商平台', defaultExpress: 'ZT', settleType: '现结' },
          { id: 'cus2', name: '花间中事批发', channel: '线下批发', defaultExpress: 'SF', settleType: '月结' }
        );
        const demoGoods = [
          { code: 'DD20261225001', name: '晶蝶长椭圆', category: '爆款甲片', costPrice: 3.2, retailPrice: 12.8, wholesalePrice: 6.5, shapes: E.SHAPES.slice(), sizes: E.SIZES.slice() },
          { code: 'DD20261225002', name: '花间中事', category: '手绘系列', costPrice: 4.5, retailPrice: 16.8, wholesalePrice: 8.5, shapes: ['细狗', '长椭', '中椭', '中长梯', '短梯'], sizes: ['S', 'M', 'L'] },
          { code: 'DD20261225003', name: '云朵短方', category: '通勤系列', costPrice: 2.8, retailPrice: 9.9, wholesalePrice: 5.2, shapes: ['短椭', '中方', '短方'], sizes: ['XS', 'S', 'M'] }
        ];
        for (const g of demoGoods) if (!e.goods.some(x => x.code === g.code)) E.saveGoods(e, s, g);
        const init = [
          ['DD20261225001', '长椭', 'M', 120], ['DD20261225001', '中椭', 'S', 86],
          ['DD20261225001', '细狗', 'XS', 45], ['DD20261225002', '中椭', 'M', 60],
          ['DD20261225002', '细狗', 'L', 32], ['DD20261225003', '短方', 'S', 74]
        ];
        for (const [code, shape, size, qty] of init) {
          if (!e.stock[E.skuKey(code, shape, size)]) E.stockChange(e, s, { code, shape, size, changeType: '期初入库', qty, sourceNo: '期初盘点-20261225' });
        }
        e.demoLoaded = true;
        op('载入示例主数据', '雅之美美甲', '成功', `${e.goods.length} 个商品`);
        return { loaded: true };
      }
      case 'clearDemo': {
        e.goods = []; e.stock = {}; e.stockLogs = []; e.subcontracts = [];
        e.payments = []; e.materialFees = []; e.receivables = []; e.expressTasks = [];
        e.opLogs = []; e.demoLoaded = true; e._demoDismissed = true;
        return { ok: true };
      }
      case 'saveGoods': return E.saveGoods(e, s, body.goods);
      case 'deleteGoods': return E.deleteGoods(e, s, body.id);
      case 'inbound': return E.inbound(e, s, body);
      case 'outbound': return E.outbound(e, s, body);
      case 'stocktaking': return E.stocktaking(e, s, body);
      case 'transitionOrder': return E.transitionOrder(e, s, body.orderNo, body.to, body);
      case 'markPrinted': return E.markPrinted(e, s, body.orderNo, body.waybill, body.info);
      case 'markFailed': return E.markFailed(e, s, body.orderNo, body.reason, body.info);
      case 'cancelWaybill': return E.cancelWaybill(e, s, body.orderNo, body.reason);
      case 'saveSupplier': {
        const rec = Object.assign({ id: body.id || 'sup' + Date.now().toString(36), status: '合作中' }, body.supplier);
        const i = e.suppliers.findIndex(x => x.id === rec.id);
        if (i >= 0) e.suppliers[i] = Object.assign({}, e.suppliers[i], rec); else e.suppliers.unshift(rec);
        op('维护代工方', rec.name); return rec;
      }
      case 'deleteSupplier': e.suppliers = e.suppliers.filter(x => x.id !== body.id); op('删除代工方', body.id); return { ok: true };
      case 'saveCustomer': {
        const rec = Object.assign({ id: body.id || 'cus' + Date.now().toString(36) }, body.customer);
        const i = e.customers.findIndex(x => x.id === rec.id);
        if (i >= 0) e.customers[i] = Object.assign({}, e.customers[i], rec); else e.customers.unshift(rec);
        op('维护客户档案', rec.name); return rec;
      }
      case 'deleteCustomer': e.customers = e.customers.filter(x => x.id !== body.id); op('删除客户档案', body.id); return { ok: true };
      case 'saveSubcontract': return E.saveSubcontract(e, s, body);
      case 'addMaterialFee': return E.addMaterialFee(e, s, body);
      case 'paySupplier': return E.paySupplier(e, s, body);
      case 'receiveCustomer': return E.receiveCustomer(e, s, body);
      case 'setUser': {
        const u = e.users.find(x => x.id === body.userId);
        if (!u) throw new Error('用户不存在');
        e.currentUser = u.id; op('切换操作人', u.name, '成功', u.role); return u;
      }
      case 'saveUser': {
        const u = Object.assign({ id: body.id || 'u' + Date.now().toString(36), active: true }, body.user);
        const i = e.users.findIndex(x => x.id === u.id);
        if (i >= 0) e.users[i] = Object.assign({}, e.users[i], u); else e.users.push(u);
        op('维护账号', u.name, '成功', u.role); return u;
      }
      case 'saveSettings': {
        e.settings = Object.assign({}, e.settings, body.settings, { feishu: Object.assign({}, e.settings.feishu, body.settings.feishu || {}) });
        op('修改系统参数', '系统设置'); return e.settings;
      }
      case 'buildStats': return { text: E.buildStats(e, s, body) };
      case 'restore': {
        const d = body.backup;
        if (!d || !d.erp) throw new Error('备份文件缺少 ERP 数据');
        if (Array.isArray(d.orders) && window.__setOrders) window.__setOrders(d.orders);
        ERP = E.ensureERP(d.erp);
        save(KEYS.orders, window.__getOrders ? window.__getOrders() : []); save(KEYS.erp, ERP);
        op('恢复备份', d.exportedAt || '未知时间'); return { ok: true };
      }
      default: throw new Error('未知 ERP 操作：' + body.action);
    }
  }

  async function action(body) {
    if (ONLINE) {
      const r = await fetch('/api/erp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json());
      if (!r.ok) throw new Error(r.error || '操作失败');
      ERP = E.ensureERP(r.erp);
      save(KEYS.erp, ERP);
      renderAll();
      return r.result;
    }
    const res = localAction(body);
    save(KEYS.erp, ERP);
    persist();
    renderAll();
    return res;
  }
  async function actSafe(body, okMsg) {
    try { const r = await action(body); if (okMsg) toast(okMsg, 'ok'); return r; }
    catch (e) { toast(e.message || '操作失败', 'err'); return null; }
  }
  function onPrintSuccess(list) {
    (list || []).forEach(o => {
      const body = { action: 'markPrinted', orderNo: o.orderNo, waybill: o.waybill, info: { requestSummary: '面单打印', responseCode: 'OK' } };
      if (ONLINE) fetch('/api/erp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
      else try { localAction(body); } catch (e) {}
    });
    if (ONLINE) {
      (list || []).forEach(o => { o.status = 'shipped'; o.erpStatus = '已发货'; o.printedAt = Date.now(); });
    } else save(KEYS.erp, ERP);
    renderAll();
  }
  function erpStatusBadge(o) {
    const s = E.erpStatusOf(o);
    return `<span class="badge ${statusCls(s)}">${esc(s)}</span>`;
  }
  function orderItemsHTML(o) {
    const its = o.items || [];
    if (!its.length) return `<span style="color:var(--muted);font-size:11.5px">${esc(o.inner || '无明细')}</span>`;
    return its.map(it => {
      const cd = typeof goodsLineCode==='function' ? goodsLineCode(it) : (it.code||'');
      const nm = typeof goodsLineName==='function' ? goodsLineName(it,null) : (it.name||'');
      return `${esc(cd)}${cd?' ':''}${esc(nm)} ${esc(it.shape)} ${esc(it.size)} ×${it.qty}`;
    }).join('；');
  }
  function letterBar(active, onpick) {
    return `<div class="chip-row" style="margin-bottom:12px">${['全部', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), '#'].map(c =>
      `<span class="chip ${active === (c === '全部' ? '' : c) ? 'active' : ''}" style="padding:3px 7px;font-size:11px" onclick="${onpick('" + c + "')}">${c}</span>`).join('')}</div>`;
  }
  function card(title, sub, body, right) {
    return `<div class="card" style="margin-bottom:18px"><div class="card-head"><div><div class="card-title">${title}</div>${sub ? `<div class="card-sub">${sub}</div>` : ''}</div><div class="toolbar">${right || ''}</div></div>${body}</div>`;
  }

  /* ==================== 商品与 SKU ==================== */
  function renderGoods() {
    const e = ERP, q = UI.goodsQ.trim().toLowerCase();
    const list = e.goods.filter(g => {
      if (UI.statsLetter && g.pinyin !== UI.statsLetter) return false;
      return !q || [g.code, g.name, g.pinyin, g.category].join(' ').toLowerCase().includes(q);
    });
    const skuCount = e.goods.reduce((s, g) => s + g.shapes.length * g.sizes.length, 0);
    const totalQty = Object.values(e.stock).reduce((s, x) => s + x.qty, 0);
    const warn = e.settings.warningThreshold > 0 ? E.allSkuRows(e, false).filter(r => r.available < e.settings.warningThreshold).length : 0;
    const sel = e.goods.find(g => g.code === UI.selGoods) || list[0] || e.goods[0];
    if (sel) UI.selGoods = sel.code;
    const matrix = sel ? E.skuMatrix(e, sel.code) : [];
    const body = `<div style="display:grid;grid-template-columns:1.05fr .95fr;gap:18px;align-items:start">
      <div class="card">
        <div class="card-head"><div><div class="card-title">商品档案</div><div class="card-sub">货号唯一 · 按商品×甲型×尺码动态生成 SKU</div></div>
          <button class="btn btn-primary btn-sm" onclick="YZ_UI.openGoodsModal()">+ 新增商品</button></div>
        <div style="padding:0 18px 14px"><input class="ctl" style="width:100%" placeholder="按货号 / 商品名 / 拼音首字母检索" value="${esc(UI.goodsQ)}" oninput="YZ_UI.setGoodsQ(this.value)"></div>
        <div style="padding:0 18px 10px">${letterBar(UI.statsLetter, c => `YZ_UI.setLetter(${c})`)}</div>
        <table class="table"><thead><tr><th>编号 / 名称</th><th>拼音</th><th>分类</th><th>甲型×尺码</th><th>状态</th><th>操作</th></tr></thead><tbody>
        ${list.length ? list.map(g => `<tr class="${sel && sel.code === g.code ? 'selected' : ''}" onclick="YZ_UI.selectGoods('${esc(g.code)}')" style="cursor:pointer">
          <td><div style="font-weight:700">${esc(g.code)}</div><div style="font-size:12px">${esc(g.name)}</div></td>
          <td class="mono">${esc(g.pinyin)}</td><td>${esc(g.category || '—')}</td>
          <td class="mono">${g.shapes.length}×${g.sizes.length} = ${g.shapes.length * g.sizes.length}</td>
          <td>${pill(g.status, g.status === '在售' ? 'badge-shipped' : 'badge-pending')}</td>
          <td><button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();YZ_UI.openGoodsModal('${esc(g.code)}')">编辑</button>
          <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();YZ_UI.delGoods('${esc(g.code)}')">删除</button></td></tr>`).join('')
          : `<tr><td colspan="6"><div class="empty">暂无商品，点击「新增商品」开始建档</div></td></tr>`}
        </tbody></table>
      </div>
      <div class="card">
        <div class="card-head"><div><div class="card-title">${sel ? esc(sel.code + ' ' + sel.name) : 'SKU 矩阵'}</div>
          <div class="card-sub">固定顺序：甲型 ${E.SHAPES.join('→')} ｜ 尺码 XS→S→M→L</div></div></div>
        ${sel ? `<div style="padding:0 16px 16px;overflow:auto"><table class="table"><thead><tr><th>甲型</th>${E.SIZES.map(s => `<th>${s}</th>`).join('')}</tr></thead><tbody>
          ${E.SHAPES.filter(sh => sel.shapes.includes(sh)).map(sh => `<tr><td style="font-weight:700">${sh}</td>${E.SIZES.map(sz => {
            const row = matrix.find(r => r.shape === sh && r.size === sz);
            if (!row) return `<td style="color:#cbd5e1">—</td>`;
            const warn = e.settings.warningThreshold > 0 && row.available < e.settings.warningThreshold;
            return `<td style="${warn ? 'background:#fef2f2;font-weight:700;color:#dc2626' : ''}" title="实际 ${row.qty} / 预占 ${row.locked} / 可用 ${row.available}">
              <a href="javascript:void(0)" onclick="YZ_UI.openStockModal('${esc(sel.code)}','${sh}','${sz}')" style="color:inherit;text-decoration:none">${row.available}</a>
              ${row.locked ? `<span style="font-size:10px;color:#64748b"> (预${row.locked})</span>` : ''}</td>`;
          }).join('')}</tr>`).join('')}
        </tbody></table><div class="note info" style="margin:12px 0 0">点击数量可快速登记入库/出库/盘点；数字为「可用库存 = 实际 − 预占」。</div></div>`
          : `<div class="empty">请先选择或新增商品</div>`}
      </div>
    </div>`;
    return card(`商品与 SKU 主数据 <span class="badge badge-printed">${e.goods.length} 款商品</span>`,
      '商品名自动生成拼音首字母，支持按首字母检索与统计索引',
      `<div class="stats" style="margin:0 0 16px">${statCard('商品款式', e.goods.length)}${statCard('启用 SKU 组合', skuCount)}${statCard('库存总量', totalQty)}${statCard('低库存预警', warn, warn ? 'stat-warn' : '')}</div>${body}`,
      `<button class="btn btn-ghost btn-sm" onclick="YZ_UI.exportGoodsCSV()">导出商品</button>`);
  }
  function statCard(label, val, cls) {
    return `<div class="stat"><div class="stat-label">${label}</div><div class="stat-num ${cls || ''}">${val}</div></div>`;
  }
  function setGoodsQ(v) { UI.goodsQ = v; renderOnly('goods'); const inp = $('#view-goods input[placeholder*="拼音首字母"]'); if (inp) { inp.focus(); inp.setSelectionRange(v.length, v.length); } }
  function selectGoods(code) { UI.selGoods = code; renderOnly('goods'); }
  function setLetter(c) { UI.statsLetter = c === '全部' ? '' : c; renderOnly('goods'); }
  function delGoods(code) {
    if (!confirm('确认删除商品 ' + code + '？有库存的商品不可删除。')) return;
    actSafe({ action: 'deleteGoods', id: code }, '已删除');
  }
  function openGoodsModal(code) {
    const g = code ? ERP.goods.find(x => x.code === code) : null;
    const shapes = g ? g.shapes : E.SHAPES;
    const sizes = g ? g.sizes : E.SIZES;
    const body = `<div class="form-grid">
      <div class="field"><label>货号 *</label><input id="g-code" value="${esc(g ? g.code : '')}" placeholder="如 DD20261225004"></div>
      <div class="field"><label>商品名称（款式名）*</label><input id="g-name" value="${esc(g ? g.name : '')}" placeholder="如 晶蝶长椭圆"></div>
      <div class="field"><label>分类</label><input id="g-cat" value="${esc(g ? g.category : '')}"></div>
      <div class="field"><label>状态</label><select id="g-status"><option ${!g || g.status === '在售' ? 'selected' : ''}>在售</option><option ${g && g.status === '停售' ? 'selected' : ''}>停售</option></select></div>
      <div class="field"><label>成本价</label><input id="g-cost" type="number" step="0.01" value="${g ? g.costPrice : ''}"></div>
      <div class="field"><label>零售价 / 批发价</label><div style="display:flex;gap:8px"><input id="g-retail" type="number" step="0.01" value="${g ? g.retailPrice : ''}" placeholder="零售"><input id="g-wholesale" type="number" step="0.01" value="${g ? g.wholesalePrice : ''}" placeholder="批发"></div></div>
      <div class="field full"><label>适用甲型（勾选后自动生成 SKU）</label><div class="chip-row" id="g-shapes">
        ${E.SHAPES.map(s => `<span class="chip ${shapes.includes(s) ? 'active' : ''}" data-v="${s}" onclick="this.classList.toggle('active')">${s}</span>`).join('')}</div></div>
      <div class="field full"><label>启用尺码（固定顺序 XS→S→M→L）</label><div class="chip-row" id="g-sizes">
        ${E.SIZES.map(s => `<span class="chip ${sizes.includes(s) ? 'active' : ''}" data-v="${s}" onclick="this.classList.toggle('active')">${s}</span>`).join('')}</div></div>
      <div class="field full"><label>备注</label><input id="g-remark" value="${esc(g ? g.remark : '')}"></div>
    </div>`;
    openModal(g ? '编辑商品' : '新增商品', body,
      `<button class="btn btn-ghost" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="YZ_UI.saveGoodsForm('${esc(code || '')}')">保存商品</button>`);
  }
  function saveGoodsForm(code) {
    const val = (id) => ($(id) ? $(id).value.trim() : '');
    const pick = (sel) => $$(sel + ' .chip.active').map(x => x.dataset.v);
    const data = {
      id: code ? (ERP.goods.find(x => x.code === code) || {}).id : undefined,
      code: val('#g-code'), name: val('#g-name'), category: val('#g-cat'), status: val('#g-status'),
      costPrice: val('#g-cost'), retailPrice: val('#g-retail'), wholesalePrice: val('#g-wholesale'),
      shapes: pick('#g-shapes'), sizes: pick('#g-sizes'), remark: val('#g-remark')
    };
    actSafe({ action: 'saveGoods', goods: data }, '商品已保存').then(r => { if (r) { UI.selGoods = r.code; closeModal(); } });
  }
  function exportGoodsCSV() {
    const rows = [['货号', '商品名称', '拼音首字母', '分类', '成本价', '零售价', '批发价', '状态', '甲型', '尺码']];
    ERP.goods.forEach(g => rows.push([g.code, g.name, g.pinyin, g.category, g.costPrice, g.retailPrice, g.wholesalePrice, g.status, g.shapes.join('/'), g.sizes.join('/')]));
    download('雅之美商品档案.csv', rows.map(r => r.map(csvEscape).join(',')), 'text/csv;charset=utf-8');
  }

  /* ==================== 库存台账 ==================== */
  function renderStock() {
    const e = ERP, q = UI.stockQ.trim().toLowerCase();
    let rows = E.allSkuRows(e, UI.stockHideZero);
    if (q) rows = rows.filter(r => [r.code, r.name, r.pinyin, r.shape, r.size].join(' ').toLowerCase().includes(q));
    const warnT = e.settings.warningThreshold || 0;
    const matrix = card('库存总览',
      '可用 = 实际库存 − 预占；所有变动必须有来源单据，流水不可编辑删除',
      `<div class="toolbar" style="padding:0 18px 14px;justify-content:space-between">
        <div class="toolbar"><input class="ctl" style="width:240px" placeholder="搜索商品/货号/甲型/尺码" value="${esc(UI.stockQ)}" oninput="YZ_UI.setStockQ(this.value)">
        <label style="font-size:12px;display:flex;align-items:center;gap:5px"><input type="checkbox" ${UI.stockHideZero ? 'checked' : ''} onchange="YZ_UI.toggleHideZero(this.checked)"> 隐藏数量为 0 的组合</label></div>
        <div class="toolbar"><button class="btn btn-ghost btn-sm" onclick="YZ_UI.openStockModal()">入库登记</button>
        <button class="btn btn-ghost btn-sm" onclick="YZ_UI.openStockModal(null,null,null,'out')">出库登记</button>
        <button class="btn btn-ghost btn-sm" onclick="YZ_UI.openStockModal(null,null,null,'check')">库存盘点</button>
        <button class="btn btn-primary btn-sm" onclick="YZ_UI.copyStats()">复制统计文本</button></div>
      </div>
      <div style="overflow:auto;max-height:460px"><table class="table"><thead><tr><th>商品</th><th>甲型</th><th>尺码</th><th>实际库存</th><th>预占</th><th>可用</th><th>在途</th><th>状态</th><th>操作</th></tr></thead><tbody>
      ${rows.length ? rows.map(r => `<tr class="${warnT > 0 && r.available < warnT ? 'row-warn' : ''}">
        <td><div style="font-weight:700">${esc(r.code)}</div><div style="font-size:11.5px;color:var(--muted)">${esc(r.name)}</div></td>
        <td>${r.shape}</td><td class="mono">${r.size}</td><td class="mono">${r.qty}</td><td class="mono">${r.locked}</td>
        <td class="mono" style="font-weight:800">${r.available}</td><td class="mono">${r.inTransit}</td>
        <td>${warnT > 0 && r.available < warnT ? pill('低于预警', 'badge-pending') : pill('正常', 'badge-shipped')}</td>
        <td><button class="btn btn-ghost btn-sm" onclick="YZ_UI.openStockModal('${esc(r.code)}','${r.shape}','${r.size}')">变动</button></td></tr>`).join('')
        : `<tr><td colspan="9"><div class="empty">暂无库存数据</div></td></tr>`}
      </tbody></table></div>`,
      `<div style="display:flex;align-items:center;gap:6px;font-size:12px">安全库存阈值 <input id="warn-th" type="number" min="0" style="width:70px;padding:5px 8px;border:1px solid var(--line2);border-radius:6px" value="${warnT}"> <button class="btn btn-ghost btn-sm" onclick="YZ_UI.saveWarnThreshold()">保存</button></div>`);
    const logs = card('库存流水 <span class="badge badge-printed">仅可新增冲正，不可编辑删除</span>',
      '每条记录含变动前后数量与来源单据号，可追溯至订单或回货单',
      `<div style="overflow:auto;max-height:420px"><table class="table"><thead><tr><th>时间</th><th>SKU</th><th>变动类型</th><th>数量</th><th>前→后</th><th>预占</th><th>来源单据</th><th>操作人</th></tr></thead><tbody>
        ${e.stockLogs.length ? e.stockLogs.slice(0, 300).map(l => `<tr><td style="font-size:11.5px">${fmt(l.time)}</td>
          <td class="mono" style="font-size:11.5px">${esc(l.code)} ${esc(l.shape)} ${esc(l.size)}</td>
          <td>${pill(l.changeType, l.qty < 0 ? 'badge-pending' : 'badge-shipped')}</td>
          <td class="mono" style="font-weight:700">${l.qty > 0 ? '+' : ''}${l.qty || 0}${l.lockDelta ? ' (锁' + (l.lockDelta > 0 ? '+' : '') + l.lockDelta + ')' : ''}</td>
          <td class="mono">${l.beforeQty} → ${l.afterQty}</td><td class="mono">${l.locked}</td>
          <td class="mono" style="font-size:11.5px">${esc(l.sourceNo)}</td><td>${esc(l.operator || '—')}</td></tr>`).join('')
          : `<tr><td colspan="8"><div class="empty">暂无流水</div></td></tr>`}
        </tbody></table></div>`);
    return matrix + logs;
  }
  function setStockQ(v) { UI.stockQ = v; renderOnly('stock'); const inp = $('#view-stock input[placeholder*="搜索商品"]'); if (inp) { inp.focus(); inp.setSelectionRange(v.length, v.length); } }
  function toggleHideZero(v) { UI.stockHideZero = v; renderOnly('stock'); }
  function saveWarnThreshold() { actSafe({ action: 'saveSettings', settings: { warningThreshold: Math.max(0, +$('#warn-th').value || 0) } }, '预警阈值已保存'); }
  function openStockModal(code, shape, size, mode) {
    const e = ERP;
    const goods = code || (e.goods[0] && e.goods[0].code) || '';
    const g = e.goods.find(x => x.code === goods);
    const shapes = g ? g.shapes : E.SHAPES;
    const sizes = g ? g.sizes : E.SIZES;
    const sh = shape || shapes[0], sz = size || sizes[0];
    const st = code ? E.stockOf(e, code, sh, sz) : null;
    const tabs = [['in', '入库'], ['out', '出库'], ['check', '盘点']];
    const cur = mode || 'in';
    const body = `<div class="form-grid">
      <div class="field full"><div class="chip-row">${tabs.map(([k, t]) => `<span class="chip ${cur === k ? 'active' : ''}" onclick="YZ_UI.stockMode('${k}',this)">${t}</span>`).join('')}</div></div>
      <div class="field full"><label>商品</label><select id="st-code" onchange="YZ_UI.openStockModal(this.value)">${e.goods.map(x => `<option value="${esc(x.code)}" ${x.code === goods ? 'selected' : ''}>${esc(x.code)} ${esc(x.name)}</option>`).join('')}</select></div>
      <div class="field"><label>甲型</label><select id="st-shape">${shapes.map(x => `<option ${x === sh ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label>尺码</label><select id="st-size">${sizes.map(x => `<option ${x === sz ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label id="st-qty-label">${cur === 'check' ? '实盘数量' : '数量'}</label><input id="st-qty" type="number" min="0" value=""></div>
      <div class="field"><label>来源单据号 *（必填，可追溯）</label><input id="st-src" value="" placeholder="如 SUB-20261225-01 / PD-001"></div>
      <div class="field full"><label>出入库类型</label><select id="st-type">
        ${cur === 'out' ? ['样品出库', '报废', '盘亏', '其他出库'].map(t => `<option>${t}</option>`).join('')
          : ['代工回货', '采购入库', '退货入库', '盘盈'].map(t => `<option>${t}</option>`).join('')}</select></div>
      ${st ? `<div class="field full"><div class="note info">当前 ${esc(sh)} ${esc(sz)}：实际 ${st.qty} · 预占 ${st.locked} · 可用 ${Math.max(0, st.qty - st.locked)}</div></div>` : ''}
    </div>`;
    openModal(cur === 'in' ? '入库登记' : cur === 'out' ? '出库登记' : '库存盘点', body,
      `<button class="btn btn-ghost" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="YZ_UI.submitStock('${cur}')">确认提交</button>`);
    window.__stockMode = cur;
  }
  function stockMode(k, el) {
    window.__stockMode = k;
    $$('#modal-root .chip').forEach(c => c.classList.toggle('active', c === el));
    const act = $('#modal-root .modal-foot .btn-primary');
    if (act) act.textContent = '确认提交';
    const l = $('#st-qty-label'); if (l) l.textContent = k === 'check' ? '实盘数量' : '数量';
  }
  function submitStock(mode) {
    const data = {
      action: mode === 'out' ? 'outbound' : mode === 'check' ? 'stocktaking' : 'inbound',
      code: $('#st-code').value, shape: $('#st-shape').value, size: $('#st-size').value,
      qty: mode === 'check' ? $('#st-qty').value : $('#st-qty').value,
      actual: $('#st-qty').value,
      sourceNo: $('#st-src').value.trim(), type: $('#st-type').value
    };
    if (!data.sourceNo) { toast('必须填写来源单据号', 'err'); return; }
    actSafe(data, '库存已更新并生成流水').then(r => { if (r) closeModal(); });
  }

  /* ==================== 7.1 发货统计输出 ==================== */
  function renderStats() {
    const e = ERP;
    const text = E.buildStats(e, currentState(), UI.statsSource === 'shipped'
      ? { source: 'shipped', date: UI.statsDate, mode: UI.statsMode }
      : { source: 'stock', mode: UI.statsMode });
    // 按编号+商品名顺序建立拼音首字母索引（新增置顶）
    const seen = new Map();
    for (const g of e.goods) if (!seen.has(g.code)) seen.set(g.code, { code: g.code, name: g.name, pinyin: g.pinyin });
    const items = Array.from(seen.values()).filter(g => !UI.statsLetter || g.pinyin === UI.statsLetter);
    const letters = Array.from(new Set(e.goods.map(g => g.pinyin))).sort();
    return `<div style="display:grid;grid-template-columns:1fr 300px;gap:18px;align-items:start">
      ${card('统计输出文本 <span class="badge badge-shipped">符合 PRD 7.1 规则</span>',
        '款式独立成行置顶 · 同商品同甲型同尺码合并 · 0 不输出 · 固定甲型/尺码顺序 · 款式间空行 · 无总数无乘号',
        `<textarea id="stats-text" readonly style="width:100%;min-height:460px;padding:14px;border:1px solid var(--line2);border-radius:8px;font-family:ui-monospace,Consolas,monospace;font-size:13px;line-height:1.65;background:#f8fafc;resize:vertical">${esc(text || '（暂无已发货订单明细；可在右侧切换「库存统计」查看当前库存汇总）')}</textarea>`,
        `<button class="btn btn-primary btn-sm" onclick="YZ_UI.copyStats()">一键复制</button>
         <button class="btn btn-ghost btn-sm" onclick="YZ_UI.exportStatsCSV()">导出 CSV</button>`)}
      <div class="card">
        <div class="card-head"><div><div class="card-title">输出设置</div><div class="card-sub">口径与格式</div></div></div>
        <div style="padding:0 16px 16px;display:flex;flex-direction:column;gap:12px">
          <div class="field"><label>统计口径</label><select onchange="YZ_UI.setStatsOpt('source',this.value)">
            <option value="shipped" ${UI.statsSource === 'shipped' ? 'selected' : ''}>发货统计（已发货订单明细）</option>
            <option value="stock" ${UI.statsSource === 'stock' ? 'selected' : ''}>库存统计（当前库存数量）</option></select></div>
          <div class="field"><label>排版方式</label><select onchange="YZ_UI.setStatsOpt('mode',this.value)">
            <option value="line" ${UI.statsMode === 'line' ? 'selected' : ''}>逐条输出：甲型 尺码 数量</option>
            <option value="byShape" ${UI.statsMode === 'byShape' ? 'selected' : ''}>按甲型合并：甲型 XS n S n</option></select></div>
          ${UI.statsSource === 'shipped' ? `<div class="field"><label>发货日期（留空为全部）</label><input type="date" value="${UI.statsDate}" onchange="YZ_UI.setStatsOpt('date',this.value)"></div>` : ''}
          <div style="border-top:1px solid var(--line);padding-top:10px">
            <div style="font-size:12px;font-weight:700;margin-bottom:8px">拼音首字母索引 <span style="color:var(--muted);font-weight:400">（点击定位）</span></div>
            <div class="chip-row">${['全部', ...letters].map(c => `<span class="chip ${UI.statsLetter === (c === '全部' ? '' : c) ? 'active' : ''}" style="padding:3px 7px;font-size:11px" onclick="YZ_UI.setStatsOpt('letter','${c}')">${c}</span>`).join('')}</div>
          </div>
          <div style="border-top:1px solid var(--line);padding-top:10px">
            <div style="font-size:12px;font-weight:700;margin-bottom:6px">款式清单（新增置顶）</div>
            ${items.map(g => `<div style="padding:5px 0;border-bottom:1px solid #f1f5f9;font-size:12px"><b class="mono">${esc(g.code)}</b> ${esc(E.cleanGoodsName(g.name))} <span style="color:var(--muted)">${esc(g.pinyin)}</span></div>`).join('') || '<div style="color:var(--muted);font-size:12px">无匹配款式</div>'}
          </div>
          <button class="btn btn-soft" onclick="YZ_UI.syncFeishu()">整表覆盖同步到飞书</button>
        </div>
      </div>
    </div>`;
  }
  function setStatsOpt(k, v) {
    UI.statsOpt = true;
    UI[k === 'source' ? 'statsSource' : k === 'mode' ? 'statsMode' : k === 'date' ? 'statsDate' : 'statsLetter'] = v === '全部' ? '' : v;
    renderOnly('stats');
  }
  function copyStats() {
    const txt = $('#stats-text') ? $('#stats-text').value : E.buildStats(ERP, currentState(), { source: UI.statsSource === 'stock' ? 'stock' : 'shipped', date: UI.statsDate, mode: UI.statsMode });
    navigator.clipboard.writeText(txt).then(() => toast('统计文本已复制，可直接粘贴到飞书表格', 'ok')).catch(() => {
      const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
      toast('统计文本已复制', 'ok');
    });
  }
  function exportStatsCSV() {
    const txt = $('#stats-text') ? $('#stats-text').value : '';
    download('雅之美发货统计.csv', '\ufeff' + txt.split('\n').map(l => csvEscape(l)).join('\n'), 'text/csv;charset=utf-8');
  }

  /* ==================== 代工回货与结算 ==================== */
  function renderSubcontract() {
    const e = ERP;
    const tabs = [['list', '回货单'], ['new', '回货登记'], ['settle', '待结算核算'], ['material', '待收款材料款']];
    let body = '';
    if (UI.subTab === 'list') {
      body = `<table class="table"><thead><tr><th>日期 / 单号</th><th>代工方</th><th>商品</th><th>单价</th><th>甲型×尺码明细</th><th>成品金额</th><th>待结算</th><th>已付</th></tr></thead><tbody>
        ${e.subcontracts.length ? e.subcontracts.map(s => `<tr><td><div class="mono">${esc(s.date)}</div><div style="font-size:11px;color:var(--muted)">${esc(s.id)}</div></td>
          <td>${esc(s.supplierName)}</td><td><b>${esc(s.code)}</b> ${esc(s.name)}</td><td class="mono">${fmtMoney(s.unitPrice)}</td>
          <td style="font-size:12px">${s.items.map(i => `${esc(i.shape)} ${esc(i.size)}×${i.qty}`).join('；')}</td>
          <td class="mono" style="font-weight:700">${fmtMoney(s.amount)}</td>
          <td class="mono">${fmtMoney((e.payments.find(p => p.subId === s.id) || {}).settleAmount || 0)}</td>
          <td class="mono">${fmtMoney((e.payments.find(p => p.subId === s.id) || {}).paidAmount || 0)}</td></tr>`).join('')
          : `<tr><td colspan="8"><div class="empty">暂无回货单</div></td></tr>`}
        </tbody></table>`;
    } else if (UI.subTab === 'new') {
      body = `<div style="padding:18px;max-width:820px">
        <div class="form-grid" style="padding:0">
          <div class="field"><label>代工方 *</label><select id="sc-sup">${e.suppliers.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
          <div class="field"><label>回货日期 *</label><input id="sc-date" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>
          <div class="field"><label>商品货号 *</label><select id="sc-code" onchange="YZ_UI.renderSubDetails()">${e.goods.map(g => `<option value="${esc(g.code)}">${esc(g.code)} ${esc(g.name)}</option>`).join('')}</select></div>
          <div class="field"><label>约定单价（固化到本单）*</label><input id="sc-price" type="number" step="0.01" min="0" value="3.20"></div>
        </div>
        <div style="font-size:12.5px;font-weight:700;margin:16px 0 8px">甲型 × 尺码明细（仅填回货数量）</div>
        <div id="sc-details"></div>
        <div style="margin-top:14px"><button class="btn btn-primary" onclick="YZ_UI.submitSubcontract()">确认回货入库并生成应付</button></div>
        <div class="note info" style="margin-top:12px">同一商品 + 同一代工方 + 同一天在回货表中只占一行，明细按甲型尺码分行展开；确认后自动生成入库流水与待结算金额。</div>
      </div>`;
      setTimeout(() => window.YZ_UI && YZ_UI.renderSubDetails(), 0);
    } else if (UI.subTab === 'settle') {
      body = `<table class="table"><thead><tr><th>代工方</th><th>待结算成品金额</th><th>待收款材料款</th><th>待结算金额</th><th>已付金额</th><th>剩余应付</th><th>操作</th></tr></thead><tbody>
        ${e.suppliers.map(s => {
          const v = E.supplierSettlement(e, s.id);
          return `<tr><td style="font-weight:700">${esc(s.name)}<div style="font-size:11px;color:var(--muted)">${esc(s.settleCycle || '')}</div></td>
            <td class="mono">${fmtMoney(v.amount)}</td><td class="mono">${fmtMoney(v.material)}</td>
            <td class="mono" style="font-weight:800">${fmtMoney(v.settleFormula)}</td><td class="mono">${fmtMoney(v.paid)}</td>
            <td class="mono" style="color:#dc2626;font-weight:700">${fmtMoney(v.due)}</td>
            <td><button class="btn btn-ghost btn-sm" onclick="YZ_UI.openPayModal('${s.id}')">登记付款</button>
                <button class="btn btn-ghost btn-sm" onclick="YZ_UI.openMaterialModal('${s.id}')">登记材料款</button></td></tr>`;
        }).join('') || `<tr><td colspan="7"><div class="empty">暂无代工方</div></td></tr>`}
        </tbody></table><div class="note info" style="margin:14px 18px 18px">核算公式（PRD 7.3）：待结算成品金额 = Σ(回货数量 × 回货时点单价)；待结算金额 = 待结算成品金额 − 待收款材料款；后续改价不回算历史回货单。</div>`;
    } else {
      body = `<table class="table"><thead><tr><th>时间</th><th>代工方</th><th>金额</th><th>备注</th></tr></thead><tbody>
        ${e.materialFees.length ? e.materialFees.map(m => `<tr><td>${fmt(m.date)}</td><td>${esc(m.supplierName)}</td><td class="mono">${fmtMoney(m.amount)}</td><td>${esc(m.note)}</td></tr>`).join('')
          : `<tr><td colspan="4"><div class="empty">暂无材料款登记</div></td></tr>`}
        </tbody></table>`;
    }
    return card(`代工回货与结算 <span class="badge badge-printed">${e.subcontracts.length} 张回货单</span>`,
      '回货入库联动库存与应付，待结算金额按 PRD 7.3 公式核算',
      `<div class="toolbar" style="padding:14px 18px 0">${tabs.map(([k, t]) => `<span class="chip ${UI.subTab === k ? 'active' : ''}" onclick="YZ_UI.setSubTab('${k}')">${t}</span>`).join('')}</div>${body}`,
      `<button class="btn btn-primary btn-sm" onclick="YZ_UI.setSubTab('new')">+ 回货登记</button>`);
  }
  function setSubTab(k) { UI.subTab = k; renderOnly('subcontract'); }
  function renderSubDetails() {
    const el = $('#sc-details'); if (!el) return;
    const code = $('#sc-code').value, g = ERP.goods.find(x => x.code === code);
    if (!g) return;
    el.innerHTML = `<div style="overflow:auto"><table class="table"><thead><tr><th>甲型</th>${E.SIZES.map(s => `<th>${s}</th>`).join('')}</tr></thead><tbody>
      ${E.SHAPES.filter(sh => g.shapes.includes(sh)).map(sh => `<tr><td style="font-weight:700">${sh}</td>${E.SIZES.map(sz => {
        if (!g.sizes.includes(sz)) return '<td style="color:#cbd5e1">—</td>';
        return `<td><input type="number" min="0" value="0" data-sh="${sh}" data-sz="${sz}" style="width:64px;padding:5px;border:1px solid var(--line2);border-radius:5px"></td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div>`;
    const price = $('#sc-price');
    if (price && !price.value) price.value = '3.20';
  }
  function submitSubcontract() {
    const items = $$('#sc-details input').filter(i => +i.value > 0).map(i => ({ shape: i.dataset.sh, size: i.dataset.sz, qty: +i.value }));
    if (!items.length) { toast('请至少填写一个甲型尺码的回货数量', 'err'); return; }
    actSafe({
      action: 'saveSubcontract', supplierId: $('#sc-sup').value, code: $('#sc-code').value,
      date: $('#sc-date').value, unitPrice: $('#sc-price').value, items
    }, '回货已入库并生成应付').then(r => { if (r) { UI.subTab = 'list'; renderOnly('subcontract'); } });
  }
  function openMaterialModal(supplierId) {
    const body = `<div class="form-grid"><div class="field"><label>代工方</label><select id="mf-sup">${ERP.suppliers.map(s => `<option value="${s.id}" ${s.id === supplierId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      <div class="field"><label>待收款材料款金额 *</label><input id="mf-amt" type="number" step="0.01" min="0.01"></div>
      <div class="field full"><label>备注</label><input id="mf-note" placeholder="如 存放甲片原料 / 包装盒"></div></div>`;
    openModal('登记待收款材料款', body, `<button class="btn btn-ghost" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="YZ_UI.submitMaterial()">确认登记</button>`);
  }
  function submitMaterial() {
    actSafe({ action: 'addMaterialFee', supplierId: $('#mf-sup').value, amount: $('#mf-amt').value, note: $('#mf-note').value }, '材料款已登记并计入待结算').then(r => { if (r) closeModal(); });
  }
  function openPayModal(supplierId) {
    const list = ERP.payments.filter(p => p.supplierId === supplierId);
    const body = `<div class="form-grid"><div class="field full"><label>选择应付单</label><select id="py-id">${list.map(p => `<option value="${p.id}">${esc(p.supplierName)} · ${fmtMoney(p.amount)} · 待结算 ${fmtMoney(p.settleAmount)}</option>`).join('')}</select></div>
      <div class="field full"><label>本次付款金额 *</label><input id="py-amt" type="number" step="0.01" min="0.01"></div></div>`;
    openModal('登记代工付款', body, `<button class="btn btn-ghost" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="YZ_UI.submitPay()">确认付款</button>`);
  }
  function submitPay() {
    actSafe({ action: 'paySupplier', payId: $('#py-id').value, amount: $('#py-amt').value }, '付款已登记').then(r => { if (r) closeModal(); });
  }

  /* ==================== 财务台账 ==================== */
  function renderFinance() {
    const e = ERP;
    const tabs = [['receivable', '销售应收'], ['payable', '代工应付']];
    let body = '';
    if (UI.finTab === 'receivable') {
      body = `<table class="table"><thead><tr><th>客户/渠道</th><th>订单号</th><th>应收金额</th><th>已收</th><th>未收</th><th>状态</th><th>操作</th></tr></thead><tbody>
        ${e.receivables.length ? e.receivables.map(r => `<tr><td>${esc(r.customer)}</td><td class="mono">${esc(r.orderNo)}</td>
          <td class="mono">${fmtMoney(r.amount)}</td><td class="mono">${fmtMoney(r.paidAmount)}</td>
          <td class="mono" style="font-weight:700">${fmtMoney(r.amount - r.paidAmount)}</td>
          <td>${pill(r.status, r.status === '已结清' ? 'badge-shipped' : 'badge-pending')}</td>
          <td><button class="btn btn-ghost btn-sm" onclick="YZ_UI.openReceiveModal('${r.id}')">登记收款</button></td></tr>`).join('')
          : `<tr><td colspan="7"><div class="empty">订单发货后自动生成销售应收</div></td></tr>`}
        </tbody></table>`;
    } else {
      body = `<table class="table"><thead><tr><th>代工方</th><th>成品金额</th><th>材料款</th><th>待结算金额</th><th>已付</th><th>剩余应付</th><th>状态</th></tr></thead><tbody>
        ${e.payments.length ? e.payments.map(p => `<tr><td>${esc(p.supplierName)}</td><td class="mono">${fmtMoney(p.amount)}</td>
          <td class="mono">${fmtMoney(p.materialAmount)}</td><td class="mono" style="font-weight:700">${fmtMoney(p.settleAmount)}</td>
          <td class="mono">${fmtMoney(p.paidAmount)}</td><td class="mono">${fmtMoney(p.settleAmount - p.paidAmount)}</td>
          <td>${pill(p.status, p.status === '已结清' ? 'badge-shipped' : 'badge-pending')}</td></tr>`).join('')
          : `<tr><td colspan="7"><div class="empty">代工回货确认后自动生成应付</div></td></tr>`}
        </tbody></table>`;
    }
    const recTotal = e.receivables.reduce((s, r) => s + (r.amount - r.paidAmount), 0);
    const payTotal = e.payments.reduce((s, p) => s + (p.settleAmount - p.paidAmount), 0);
    return `<div class="stats" style="margin-bottom:18px">${statCard('客户未收合计', fmtMoney(recTotal))}${statCard('代工未付合计', fmtMoney(payTotal))}${statCard('应收单数', e.receivables.length)}${statCard('应付单数', e.payments.length)}</div>`
      + card('财务台账', '发货自动生成销售应收；回货自动生成代工应付；收款/付款登记后自动核销',
        `<div class="toolbar" style="padding:14px 18px 0">${tabs.map(([k, t]) => `<span class="chip ${UI.finTab === k ? 'active' : ''}" onclick="YZ_UI.setFinTab('${k}')">${t}</span>`).join('')}</div>${body}`,
        `<button class="btn btn-ghost btn-sm" onclick="YZ_UI.exportFinanceCSV()">导出对账单</button>`);
  }
  function setFinTab(k) { UI.finTab = k; renderOnly('finance'); }
  function openReceiveModal(id) {
    const body = `<div class="form-grid"><div class="field full"><label>本次收款金额 *</label><input id="rc-amt" type="number" step="0.01" min="0.01"></div></div>`;
    openModal('登记客户收款', body, `<button class="btn btn-ghost" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="YZ_UI.submitReceive('${id}')">确认收款</button>`);
  }
  function submitReceive(id) {
    actSafe({ action: 'receiveCustomer', recId: id, amount: $('#rc-amt').value }, '收款已核销').then(r => { if (r) closeModal(); });
  }
  function exportFinanceCSV() {
    const rows = UI.finTab === 'receivable'
      ? [['客户', '订单号', '应收金额', '已收', '未收', '状态']].concat(ERP.receivables.map(r => [r.customer, r.orderNo, r.amount, r.paidAmount, E.money(r.amount - r.paidAmount), r.status]))
      : [['代工方', '成品金额', '材料款', '待结算金额', '已付', '状态']].concat(ERP.payments.map(p => [p.supplierName, p.amount, p.materialAmount, p.settleAmount, p.paidAmount, p.status]));
    download('雅之美对账单.csv', '\ufeff' + rows.map(r => r.map(csvEscape).join(',')).join('\n'), 'text/csv;charset=utf-8');
  }

  /* ==================== 客户与代工档案 ==================== */
  function renderPartners() {
    const e = ERP;
    const tabs = [['suppliers', '代工方档案'], ['customers', '客户档案']];
    let body = '';
    if (UI.partnerTab === 'suppliers') {
      body = `<table class="table"><thead><tr><th>代工方</th><th>联系人</th><th>电话</th><th>默认结算单价</th><th>结算周期</th><th>状态</th><th>操作</th></tr></thead><tbody>
        ${e.suppliers.map(s => `<tr><td style="font-weight:700">${esc(s.name)}</td><td>${esc(s.contact)}</td><td class="mono">${esc(s.phone)}</td>
          <td class="mono">${fmtMoney(s.defaultPrice)}</td><td>${esc(s.settleCycle)}</td><td>${pill(s.status, 'badge-shipped')}</td>
          <td><button class="btn btn-ghost btn-sm" onclick="YZ_UI.openPartnerModal('supplier','${s.id}')">编辑</button>
              <button class="btn btn-ghost btn-sm" onclick="YZ_UI.delPartner('supplier','${s.id}')">删除</button></td></tr>`).join('')
          || `<tr><td colspan="7"><div class="empty">暂无代工方</div></td></tr>`}</tbody></table>`;
    } else {
      body = `<table class="table"><thead><tr><th>客户/店铺</th><th>渠道</th><th>联系人</th><th>默认快递</th><th>结算方式</th><th>信用额度</th><th>操作</th></tr></thead><tbody>
        ${e.customers.map(c => `<tr><td style="font-weight:700">${esc(c.name)}</td><td>${esc(c.channel)}</td><td>${esc(c.contact)}</td>
          <td>${esc((CARRIERS[c.defaultExpress] || {}).name || c.defaultExpress || '—')}</td><td>${esc(c.settleType)}</td>
          <td class="mono">${fmtMoney(c.creditLimit)}</td>
          <td><button class="btn btn-ghost btn-sm" onclick="YZ_UI.openPartnerModal('customer','${c.id}')">编辑</button>
              <button class="btn btn-ghost btn-sm" onclick="YZ_UI.delPartner('customer','${c.id}')">删除</button></td></tr>`).join('')
          || `<tr><td colspan="7"><div class="empty">暂无客户档案</div></td></tr>`}</tbody></table>`;
    }
    return card('客户与代工档案', '客户默认快递渠道在新增订单时自动带出，代工方在回货登记时选择',
      `<div class="toolbar" style="padding:14px 18px 0">${tabs.map(([k, t]) => `<span class="chip ${UI.partnerTab === k ? 'active' : ''}" onclick="YZ_UI.setPartnerTab('${k}')">${t}</span>`).join('')}</div>${body}`,
      `<button class="btn btn-primary btn-sm" onclick="YZ_UI.openPartnerModal('${UI.partnerTab}')">+ 新增${UI.partnerTab === 'suppliers' ? '代工方' : '客户'}</button>`);
  }
  function setPartnerTab(k) { UI.partnerTab = k; renderOnly('partners'); }
  function openPartnerModal(type, id) {
    const isSup = type === 'supplier';
    const rec = id ? (isSup ? ERP.suppliers : ERP.customers).find(x => x.id === id) : null;
    const body = isSup ? `<div class="form-grid">
      <div class="field"><label>代工方名称 *</label><input id="p-name" value="${esc(rec ? rec.name : '')}"></div>
      <div class="field"><label>联系人</label><input id="p-contact" value="${esc(rec ? rec.contact : '')}"></div>
      <div class="field"><label>电话</label><input id="p-phone" value="${esc(rec ? rec.phone : '')}"></div>
      <div class="field"><label>默认结算单价</label><input id="p-price" type="number" step="0.01" value="${rec ? rec.defaultPrice || '' : ''}"></div>
      <div class="field"><label>结算周期</label><input id="p-cycle" value="${esc(rec ? rec.settleCycle : '')}" placeholder="月结 / 半月结"></div>
      <div class="field"><label>状态</label><select id="p-status"><option ${!rec || rec.status === '合作中' ? 'selected' : ''}>合作中</option><option ${rec && rec.status === '停用' ? 'selected' : ''}>停用</option></select></div>
    </div>` : `<div class="form-grid">
      <div class="field"><label>客户/店铺名称 *</label><input id="p-name" value="${esc(rec ? rec.name : '')}"></div>
      <div class="field"><label>渠道</label><select id="p-channel">${['电商平台', '线下批发', '其他'].map(c => `<option ${rec && rec.channel === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="field"><label>联系人</label><input id="p-contact" value="${esc(rec ? rec.contact : '')}"></div>
      <div class="field"><label>默认快递</label><select id="p-express">${Object.entries(CARRIERS).map(([k, v]) => `<option value="${k}" ${rec && rec.defaultExpress === k ? 'selected' : ''}>${v.name}</option>`).join('')}</select></div>
      <div class="field"><label>结算方式</label><input id="p-settle" value="${esc(rec ? rec.settleType : '')}" placeholder="现结 / 月结"></div>
      <div class="field"><label>信用额度</label><input id="p-credit" type="number" step="0.01" value="${rec ? rec.creditLimit || '' : ''}"></div>
    </div>`;
    openModal((rec ? '编辑' : '新增') + (isSup ? '代工方' : '客户'), body,
      `<button class="btn btn-ghost" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="YZ_UI.savePartner('${type}','${id || ''}')">保存</button>`);
  }
  function savePartner(type, id) {
    const val = s => ($(s) ? $(s).value.trim() : '');
    const data = type === 'supplier'
      ? { id, name: val('#p-name'), contact: val('#p-contact'), phone: val('#p-phone'), defaultPrice: val('#p-price'), settleCycle: val('#p-cycle'), status: val('#p-status') }
      : { id, name: val('#p-name'), channel: val('#p-channel'), contact: val('#p-contact'), defaultExpress: val('#p-express'), settleType: val('#p-settle'), creditLimit: val('#p-credit') };
    if (!data.name) { toast('名称必填', 'err'); return; }
    actSafe({ action: type === 'supplier' ? 'saveSupplier' : 'saveCustomer', id, supplier: type === 'supplier' ? data : undefined, customer: type === 'customer' ? data : undefined }, '已保存').then(r => { if (r) closeModal(); });
  }
  function delPartner(type, id) {
    if (!confirm('确认删除该档案？')) return;
    actSafe({ action: type === 'supplier' ? 'deleteSupplier' : 'deleteCustomer', id }, '已删除');
  }

  /* ==================== 系统管理 ==================== */
  function renderSystem() {
    const e = ERP;
    const u = e.users.find(x => x.id === e.currentUser) || e.users[0];
    const tabs = [['oplogs', '操作日志'], ['apilogs', '接口日志'], ['users', '账号与权限'], ['config', '飞书与备份']];
    let body = '';
    if (UI.sysTab === 'oplogs' || UI.sysTab === 'apilogs') {
      const logs = UI.sysTab === 'oplogs' ? e.opLogs : e.apiLogs;
      body = `<div style="overflow:auto;max-height:520px"><table class="table"><thead><tr><th>时间</th>${UI.sysTab === 'oplogs' ? '<th>操作人 / 角色</th><th>操作</th><th>对象</th><th>结果</th><th>详情</th>' : '<th>接口</th><th>订单号</th><th>返回码</th><th>信息</th><th>耗时</th>'}</tr></thead><tbody>
        ${logs.length ? logs.slice(0, 300).map(l => UI.sysTab === 'oplogs'
          ? `<tr><td style="font-size:11.5px">${fmt(l.time)}</td><td>${esc(l.operator)} <span style="color:var(--muted);font-size:11px">${esc(l.role)}</span></td>
             <td style="font-weight:600">${esc(l.action)}</td><td class="mono" style="font-size:11.5px">${esc(l.object)}</td>
             <td>${pill(l.result, l.result === '失败' ? 'badge-pending' : 'badge-shipped')}</td><td style="font-size:11.5px">${esc(l.detail)}</td></tr>`
          : `<tr><td style="font-size:11.5px">${fmt(l.time)}</td><td>${esc(l.apiType)}</td><td class="mono">${esc(l.orderNo)}</td>
             <td>${pill(l.responseCode, l.responseCode === 'FAIL' ? 'badge-pending' : 'badge-shipped')}</td><td style="font-size:11.5px">${esc(l.message)}</td><td class="mono">${l.costMs || 0}ms</td></tr>`).join('')
          : `<tr><td colspan="6"><div class="empty">暂无日志</div></td></tr>`}
        </tbody></table></div>`;
    } else if (UI.sysTab === 'users') {
      body = `<div style="padding:16px 18px"><div class="note info" style="margin:0 0 14px">单机模式下通过切换「当前操作人」区分操作留痕；二期启用服务端后可开启账号密码与数据范围控制。所有写操作记录操作人、时间、对象与结果，日志不可删除。</div>
        <table class="table"><thead><tr><th>姓名</th><th>角色</th><th>权限范围</th><th>状态</th><th>操作</th></tr></thead><tbody>
          ${e.users.map(x => `<tr><td style="font-weight:700">${esc(x.name)} ${x.id === e.currentUser ? pill('当前', 'badge-shipped') : ''}</td>
            <td>${esc(x.role)}</td><td style="font-size:11.5px;color:var(--muted)">${(E.PERMISSIONS[x.role] || []).join('、')}</td>
            <td>${pill(x.active ? '启用' : '停用', x.active ? 'badge-shipped' : 'badge-pending')}</td>
            <td><button class="btn btn-ghost btn-sm" onclick="YZ_UI.setUser('${x.id}')">切换为当前操作人</button></td></tr>`).join('')}
        </tbody></table></div>`;
    } else {
      const f = e.settings.feishu;
      body = `<div style="padding:18px;max-width:820px">
        <div style="font-weight:700;margin-bottom:10px">飞书表格整表覆盖同步</div>
        <div class="form-grid" style="padding:0">
          <div class="field"><label>App ID</label><input id="fs-appid" value="${esc(f.appId)}" placeholder="cli_..."></div>
          <div class="field"><label>App Secret</label><input id="fs-secret" type="password" value="${esc(f.appSecret)}" placeholder="仅存本地/服务端配置"></div>
          <div class="field"><label>电子表格 Token</label><input id="fs-token" value="${esc(f.spreadsheetToken)}" placeholder="sht..."></div>
          <div class="field"><label>工作表名称 / range</label><input id="fs-sheet" value="${esc(f.sheetId)}" placeholder="库存汇总"></div>
        </div>
        <div style="margin-top:12px"><button class="btn btn-primary btn-sm" onclick="YZ_UI.saveFeishu()">保存飞书配置</button>
          <button class="btn btn-soft btn-sm" onclick="YZ_UI.syncFeishu()">整表覆盖同步</button></div>
        <div class="note info" style="margin:12px 0">同步将按目标工作表 A1:F 范围整表覆盖，分享链接保持不变；同步前请确认人工填写区与同步区分表管理。当前状态：${esc(f.lastResult || '尚未同步')}</div>
        <div style="font-weight:700;margin:20px 0 10px">数据备份与恢复</div>
        <div class="toolbar"><button class="btn btn-ghost" onclick="backupData()">导出 JSON 备份</button>
          <button class="btn btn-ghost" onclick="restoreData()">从 JSON 恢复</button>
          ${ONLINE ? `<button class="btn btn-ghost" onclick="YZ_UI.serverBackup()">服务端备份（保留近 30 份）</button>` : ''}
          <button class="btn btn-ghost" onclick="YZ_UI.clearDemoData()">清空示例主数据</button></div>
      </div>`;
    }
    return `<div class="stats" style="margin-bottom:18px">${statCard('当前操作人', esc(u ? u.name : '—'))}${statCard('商品款式', e.goods.length)}${statCard('库存流水', e.stockLogs.length)}${statCard('操作日志', e.opLogs.length)}</div>`
      + card('系统管理', '操作日志不可删除 · 备份保留最近 30 份 · 飞书同步为可替换适配层',
        `<div class="toolbar" style="padding:14px 18px 0">${tabs.map(([k, t]) => `<span class="chip ${UI.sysTab === k ? 'active' : ''}" onclick="YZ_UI.setSysTab('${k}')">${t}</span>`).join('')}</div>${body}`,
        `<button class="btn btn-ghost btn-sm" onclick="YZ_UI.exportOpLogs()">导出日志</button>`);
  }
  function setSysTab(k) { UI.sysTab = k; renderOnly('system'); }
  function setUser(id) { actSafe({ action: 'setUser', userId: id }, '操作人已切换'); }
  function saveFeishu() {
    actSafe({ action: 'saveSettings', settings: { feishu: { appId: $('#fs-appid').value.trim(), appSecret: $('#fs-secret').value.trim(), spreadsheetToken: $('#fs-token').value.trim(), sheetId: $('#fs-sheet').value.trim() || '库存汇总' } } }, '飞书配置已保存');
  }
  async function syncFeishu() {
    if (!ONLINE) { copyStats(); return; }
    try {
      const r = await fetch('/api/erp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'syncFeishu' }) }).then(x => x.json());
      if (r.result && r.result.ok) toast(`飞书整表覆盖同步成功：${r.result.rows} 行`, 'ok');
      else toast((r.result && r.result.error) || '同步失败', 'err');
      renderAll();
    } catch (e) { toast('同步请求失败：' + e.message, 'err'); }
  }
  async function serverBackup() {
    try {
      const r = await fetch('/api/erp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'backup' }) }).then(x => x.json());
      toast('服务端备份完成，保留最近 ' + (r.result && r.result.count) + ' 份', 'ok');
    } catch (e) { toast('备份失败：' + e.message, 'err'); }
  }
  function clearDemoData() {
    if (!confirm('确认清空示例商品、库存、回货与台账？订单不会被删除。')) return;
    if (ONLINE) {
      ERP.goods = []; ERP.stock = {}; ERP.stockLogs = []; ERP.subcontracts = []; ERP.payments = []; ERP.materialFees = [];
      fetch('/api/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orders, erp: ERP }) }).then(() => { renderAll(); toast('示例主数据已清空', 'ok'); });
    } else actSafe({ action: 'clearDemo' }, '示例主数据已清空');
  }
  function exportOpLogs() {
    const rows = [['时间', '操作人', '角色', '操作', '对象', '结果', '详情']].concat(ERP.opLogs.map(l => [fmt(l.time), l.operator, l.role, l.action, l.object, l.result, l.detail]));
    download('雅之美操作日志.csv', '\ufeff' + rows.map(r => r.map(csvEscape).join(',')).join('\n'), 'text/csv;charset=utf-8');
  }

  /* ==================== 订单明细编辑（按钮式选择） ==================== */
  let draftItems = [];
  window.__draftItems = () => draftItems;
  function orderItemsEditorHTML(items) {
    draftItems = (items || []).map(x => Object.assign({}, x));
    return `<div class="field full" style="border-top:1px solid var(--line);padding-top:14px;margin-top:4px">
      <label>订单商品明细（商品 × 甲型 × 尺码，按钮选择）</label>
      <div id="oi-picker"></div>
      <div id="oi-list" style="margin-top:8px"></div>
    </div>`;
  }
  function renderOrderItemsPicker(code) {
    const e = ERP;
    const box = $('#oi-picker'); if (!box) return;
    if (code) window.__oiGoods = code;
    const g = e.goods.find(x => x.code === (window.__oiGoods || code)) || e.goods[0];
    if (g) {
      window.__oiGoods = g.code;
      if (!window.__oiShape || !g.shapes.includes(window.__oiShape)) window.__oiShape = g.shapes[0];
      if (!window.__oiSize || !g.sizes.includes(window.__oiSize)) window.__oiSize = g.sizes[0];
    }
    box.innerHTML = `<div class="chip-row" style="margin:6px 0">${e.goods.map(x => `<span class="chip ${g && x.code === g.code ? 'active' : ''}" onclick="YZ_UI.pickGoods('${esc(x.code)}')">${esc(x.code)} ${esc(E.cleanGoodsName(x.name))} <small style="opacity:.6">${esc(x.pinyin)}</small></span>`).join('') || '<span style="color:var(--muted);font-size:12px">请先在「商品与 SKU」建档</span>'}</div>
      ${g ? `<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:12px">
        <span style="font-weight:600">甲型：</span>${E.SHAPES.filter(s => g.shapes.includes(s)).map(s => `<span class="chip ${window.__oiShape === s ? 'active' : ''}" style="padding:4px 8px;font-size:11.5px" onclick="YZ_UI.pickShape('${s}')">${s}</span>`).join('')}
        <span style="font-weight:600;margin-left:6px">尺码：</span>${E.SIZES.filter(s => g.sizes.includes(s)).map(s => `<span class="chip ${window.__oiSize === s ? 'active' : ''}" style="padding:4px 8px;font-size:11.5px" onclick="YZ_UI.pickSize('${s}')">${s}</span>`).join('')}
        <span style="font-weight:600;margin-left:6px">数量：</span><button class="btn btn-ghost btn-sm" onclick="YZ_UI.qtyStep(-1)">−</button><input id="oi-qty" type="number" min="1" value="1" style="width:60px;text-align:center;padding:5px;border:1px solid var(--line2);border-radius:6px"><button class="btn btn-ghost btn-sm" onclick="YZ_UI.qtyStep(1)">+</button>
        <button class="btn btn-primary btn-sm" onclick="YZ_UI.addOrderItem('${esc(g.code)}')">+ 添加明细</button>
      </div>` : ''}`;
    renderOrderItemsList();
  }
  function renderOrderItemsList() {
    const el = $('#oi-list'); if (!el) return;
    el.innerHTML = draftItems.length ? `<table class="table" style="font-size:12px"><thead><tr><th>货号</th><th>商品</th><th>甲型</th><th>尺码</th><th>数量</th><th>单价</th><th>操作</th></tr></thead><tbody>
      ${draftItems.map((it, i) => {
        const g = ERP.goods.find(x => x.code === it.code);
        return `<tr><td class="mono">${esc(it.code)}</td><td>${esc(g ? g.name : '')}</td><td>${esc(it.shape)}</td><td>${esc(it.size)}</td>
          <td><button class="btn btn-ghost btn-sm" onclick="YZ_UI.itemQty(${i},-1)">−</button> ${it.qty} <button class="btn btn-ghost btn-sm" onclick="YZ_UI.itemQty(${i},1)">+</button></td>
          <td><input type="number" step="0.01" value="${it.price || (g ? g.retailPrice : '')}" style="width:70px;padding:4px" onchange="YZ_UI.itemPrice(${i},this.value)"></td>
          <td><button class="btn btn-ghost btn-sm" onclick="YZ_UI.removeOrderItem(${i})">删除</button></td></tr>`;
      }).join('')}</tbody></table>` : '<div style="font-size:12px;color:var(--muted)">尚未添加商品明细（可选，添加后打印成功将自动扣减对应甲型尺码库存）</div>';
  }
  function pickGoods(code) { renderOrderItemsPicker(code); }
  function pickShape(s) { window.__oiShape = s; renderOrderItemsPicker(); }
  function pickSize(s) { window.__oiSize = s; renderOrderItemsPicker(); }
  function qtyStep(d) { const el = $('#oi-qty'); if (el) el.value = Math.max(1, (+el.value || 1) + d); }
  function addOrderItem(code) {
    const g = ERP.goods.find(x => x.code === code);
    if (!g) return;
    const shape = window.__oiShape || g.shapes[0], size = window.__oiSize || g.sizes[0];
    const qty = Math.max(1, +($('#oi-qty') ? $('#oi-qty').value : 1) || 1);
    const found = draftItems.find(x => x.code === code && x.shape === shape && x.size === size);
    if (found) found.qty += qty;
    else draftItems.push({ code, shape, size, qty, price: g.retailPrice || 0 });
    renderOrderItemsList();
  }
  function itemQty(i, d) { draftItems[i].qty = Math.max(1, draftItems[i].qty + d); renderOrderItemsList(); }
  function itemPrice(i, v) { draftItems[i].price = +v || 0; }
  function removeOrderItem(i) { draftItems.splice(i, 1); renderOrderItemsList(); }
  function getDraftItems() { return draftItems.map(x => Object.assign({}, x)); }
  function initDraft(items) { draftItems = (items || []).map(x => Object.assign({}, x)); }

  function renderOnly(viewName) {
    const map = { goods: renderGoods, stock: renderStock, stats: renderStats, subcontract: renderSubcontract, finance: renderFinance, partners: renderPartners, system: renderSystem };
    if (map[viewName] && $('#view-' + viewName)) $('#view-' + viewName).innerHTML = map[viewName]();
  }

  window.YZ_UI = {
    state, setOnline, applyServerERP, init, action, actSafe, localAction, onPrintSuccess,
    erpStatusBadge, orderItemsHTML, renderOnly,
    renderGoods, renderStock, renderStats, renderSubcontract, renderFinance, renderPartners, renderSystem,
    setGoodsQ, selectGoods, setLetter, openGoodsModal, saveGoodsForm, delGoods, exportGoodsCSV,
    setStockQ, toggleHideZero, saveWarnThreshold, openStockModal, stockMode, submitStock,
    setStatsOpt, copyStats, exportStatsCSV,
    setSubTab, renderSubDetails, submitSubcontract, openMaterialModal, submitMaterial, openPayModal, submitPay,
    setFinTab, openReceiveModal, submitReceive, exportFinanceCSV,
    setPartnerTab, getPartnerTab: () => UI.partnerTab, openPartnerModal, savePartner, delPartner,
    setSysTab, setUser, saveFeishu, syncFeishu, serverBackup, clearDemoData, exportOpLogs,
    orderItemsEditorHTML, renderOrderItemsPicker, pickGoods, pickShape, pickSize, qtyStep,
    addOrderItem, itemQty, itemPrice, removeOrderItem, getDraftItems, initDraft
  };
})();
