/**
 * 快递打单工作台 · 本地同步后端（零第三方依赖，Node >= 18）
 * 启动：node server.js   或   ./start.sh
 * 访问：http://127.0.0.1:3000
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PLATFORMS, fetchPlatformOrders } = require('./adapters');
const ERP = require('./erp');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = +(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const CONFIG_FILE = path.join(ROOT, 'config.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJSON(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}
function now() { return new Date().toISOString(); }
function log(...a) { console.log(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}]`, ...a); }

let state = readJSON(STATE_FILE, { orders: [], logs: [], settings: null, apiConfig: null, erp: null });
ERP.ensureERP(state);
state.onChange = () => writeJSON(STATE_FILE, state);
let config = readJSON(CONFIG_FILE, null) || buildDefaultConfig();
if (!config.platforms) config = buildDefaultConfig();

function buildDefaultConfig() {
  const platforms = {};
  for (const [id, p] of Object.entries(PLATFORMS)) platforms[id] = JSON.parse(JSON.stringify(p.defaults));
  return {
    syncIntervalSec: 60,
    kuaidi100: { customer: '', key: '', secret: '', templateMap: { SF: '', ZT: '', YT: '', YD: '', ST: '', JT: '', JD: '', EMS: '' } },
    platforms
  };
}
writeJSON(CONFIG_FILE, config);
writeJSON(STATE_FILE, state);

function orderKey(o) { return `${o.platform || 'manual'}:${o.orderNo || o.id}`; }
function mergeOrders(existing, incoming, preferIncoming = false) {
  const map = new Map();
  for (const o of existing) if (o && (o.id || o.orderNo)) map.set(orderKey(o), o);
  for (const o of incoming) {
    if (!o || !o.id && !o.orderNo) continue;
    const k = orderKey(o);
    const old = map.get(k);
    if (!old) { map.set(k, o); continue; }
    let merged;
    if (preferIncoming) {
      // 客户端推送（订单编辑）：以本次推送的字段为准，仅兜底保留服务端已有的单号/打印时间
      merged = Object.assign({}, old, o);
      if (!merged.id && old.id) merged.id = old.id;
      if (!merged.waybill && old.waybill) merged.waybill = old.waybill;
      if (!merged.printedAt && old.printedAt) merged.printedAt = old.printedAt;
    } else {
      // 平台同步：保留本地已打单/已发货状态与运单号，只补平台新增字段
      merged = Object.assign({}, o, old);
      merged.status = old.status || o.status;
      merged.waybill = old.waybill || o.waybill;
      merged.printedAt = old.printedAt || o.printedAt;
    }
    map.set(k, merged);
  }
  return Array.from(map.values());
}
function addSyncLog(action, detail, level = 'info') {
  state.logs = state.logs || [];
  state.logs.unshift({ id: 'sync' + Date.now() + Math.random().toString(36).slice(2, 5), time: Date.now(), action, detail, level });
  if (state.logs.length > 500) state.logs.length = 500;
  writeJSON(STATE_FILE, state);
}
function publicConfig() {
  const safe = JSON.parse(JSON.stringify(config));
  for (const p of Object.values(safe.platforms)) {
    for (const k of ['appSecret', 'clientSecret', 'accessToken', 'session']) {
      if (p[k]) { p['has_' + k] = true; p[k] = ''; }
    }
    if (p.decrypt && p.decrypt.key) { p.decrypt.hasKey = true; p.decrypt.key = ''; }
  }
  if (safe.kuaidi100) {
    if (safe.kuaidi100.key) { safe.kuaidi100.hasKey = true; safe.kuaidi100.key = ''; }
    if (safe.kuaidi100.secret) { safe.kuaidi100.hasSecret = true; safe.kuaidi100.secret = ''; }
  }
  return safe;
}
function applyConfig(prev, next) {
  const out = JSON.parse(JSON.stringify(prev));
  for (const [id, np] of Object.entries(next.platforms || {})) {
    const pp = out.platforms[id] || JSON.parse(JSON.stringify(PLATFORMS[id].defaults));
    for (const [k, v] of Object.entries(np)) {
      if (k.startsWith('has_')) continue;
      if (['appSecret', 'clientSecret', 'accessToken', 'session'].includes(k) && !v && pp['has_' + k]) continue;
      if (k === 'fieldMap' || k === 'decrypt') {
        pp[k] = Object.assign({}, pp[k] || {}, v || {});
        if (k === 'decrypt' && !v.key && pp.decrypt.hasKey) pp.decrypt.key = prev.platforms[id].decrypt.key;
      } else pp[k] = v;
    }
    out.platforms[id] = pp;
  }
  if (next.syncIntervalSec) out.syncIntervalSec = Math.max(10, Math.min(3600, +next.syncIntervalSec || 60));
  if (next.kuaidi100) {
    out.kuaidi100 = Object.assign({}, out.kuaidi100, next.kuaidi100);
    if (!next.kuaidi100.key && out.kuaidi100.hasKey) out.kuaidi100.key = prev.kuaidi100.key;
    if (!next.kuaidi100.secret && out.kuaidi100.hasSecret) out.kuaidi100.secret = prev.kuaidi100.secret;
  }
  delete out._mask;
  return out;
}

/* ---------------- 平台同步 ---------------- */
const syncState = {};
async function syncPlatform(id) {
  const cfg = config.platforms[id];
  if (!cfg) return { ok: false, error: '未知平台' };
  const required = id === 'pinduoduo' ? ['clientId', 'clientSecret', 'accessToken']
    : id === 'taobao' ? ['appKey', 'appSecret', 'session']
    : ['appKey', 'appSecret', 'accessToken'];
  const missing = required.filter(k => !cfg[k]);
  if (missing.length) {
    const msg = '缺少配置：' + missing.join('、');
    syncState[id] = { lastAt: Date.now(), ok: false, error: msg };
    return { ok: false, error: msg };
  }
  try {
    const r = await fetchPlatformOrders(id, cfg);
    state.orders = mergeOrders(state.orders || [], r.orders);
    writeJSON(STATE_FILE, state);
    syncState[id] = { lastAt: Date.now(), ok: true, count: r.count, sampleKeys: r.sampleKeys, error: '' };
    const msg = `${PLATFORMS[id].name} 同步 ${r.count} 单（新增/更新）`;
    log('✓', msg);
    addSyncLog('店铺同步 · ' + PLATFORMS[id].name, msg, 'ok');
    return { ok: true, count: r.count, sampleKeys: r.sampleKeys };
  } catch (e) {
    const msg = e.message || String(e);
    syncState[id] = { lastAt: Date.now(), ok: false, error: msg };
    log('✗', PLATFORMS[id].name, msg);
    addSyncLog('同步失败 · ' + PLATFORMS[id].name, msg, 'err');
    return { ok: false, error: msg };
  }
}
let syncing = false;
async function syncAllEnabled() {
  if (syncing) return;
  syncing = true;
  try {
    for (const id of Object.keys(config.platforms)) {
      if (config.platforms[id].enabled) await syncPlatform(id);
    }
  } finally { syncing = false; }
}
setInterval(syncAllEnabled, (config.syncIntervalSec || 60) * 1000);
setTimeout(syncAllEnabled, 1500);

/* ---------------- 电子面单取号代理 ---------------- */
async function getWaybill(order) {
  const k = config.kuaidi100 || {};
  if (k.customer && k.key && k.secret && k.templateMap && k.templateMap[order.carrier]) {
    const param = {
      customer: k.customer, sendType: 0, tempid: k.templateMap[order.carrier],
      orderId: order.orderNo,
      sendManName: order.sender?.name || '', sendManMobile: order.sender?.phone || '',
      sendManPrintAddr: order.sender?.address || '',
      returnManName: order.sender?.name || '', returnManMobile: order.sender?.phone || '',
      returnManPrintAddr: order.sender?.address || '',
      receiveManName: order.name, receiveManMobile: order.fullPhone || order.phone,
      receiveManPrintAddr: [order.province, order.city, order.address].filter(Boolean).join(' '),
      weight: order.weight || '1', payType: 'SHIPPAY'
    };
    const sign = crypto.createHash('md5').update(JSON.stringify(param) + k.key + k.secret).digest('hex').toUpperCase();
    const body = new URLSearchParams({ param: JSON.stringify(param), sign });
    const res = await fetch('https://poll.kuaidi100.com/printapi/printtask.do', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body
    });
    const json = await res.json();
    const no = json.kuaidiNum || json.result?.kuaidiNum;
    if (!no) throw new Error('快递100返回：' + JSON.stringify(json).slice(0, 200));
    return { waybill: no, simulated: false };
  }
  const prefix = { SF: 'SF', ZT: 'ZT', YT: 'YT', YD: 'YD', ST: 'ST', JT: 'JT', JD: 'JD', EMS: 'EMS' }[order.carrier] || 'KD';
  const d = new Date(), p = n => String(n).padStart(2, '0');
  let s = ''; for (let i = 0; i < 10; i++) s += Math.floor(Math.random() * 10);
  return { waybill: prefix + String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) + s, simulated: true };
}

/* ---------------- 轻量 ERP 业务分发 ---------------- */
function loadDemoData(e, state) {
  const demo = {
    goods: [
      { code: 'DD20261225001', name: '晶蝶长椭圆', category: '爆款甲片', costPrice: 3.2, retailPrice: 12.8, wholesalePrice: 6.5, shapes: ERP.SHAPES.slice(), sizes: ERP.SIZES.slice() },
      { code: 'DD20261225002', name: '花间中事', category: '手绘系列', costPrice: 4.5, retailPrice: 16.8, wholesalePrice: 8.5, shapes: ['细狗', '长椭', '中椭', '中长梯', '短梯'], sizes: ['S', 'M', 'L'] },
      { code: 'DD20261225003', name: '云朵短方', category: '通勤系列', costPrice: 2.8, retailPrice: 9.9, wholesalePrice: 5.2, shapes: ['短椭', '中方', '短方'], sizes: ['XS', 'S', 'M'] }
    ],
    suppliers: [
      { name: '昆山精工甲片厂', contact: '王经理', phone: '13800002222', settleCycle: '月结' },
      { name: '义乌美宸代工', contact: '李经理', phone: '13900003333', settleCycle: '半月结' }
    ],
    customers: [
      { name: '抖音旗舰店', channel: '电商平台', defaultExpress: 'ZT', settleType: '现结' },
      { name: '花间中事批发', channel: '线下批发', defaultExpress: 'SF', settleType: '月结' }
    ]
  };
  const created = [];
  for (const g of demo.goods) if (!e.goods.some(x => x.code === g.code)) created.push(ERP.saveGoods(e, state, g));
  for (const s of demo.suppliers) if (!e.suppliers.some(x => x.name === s.name)) e.suppliers.push(Object.assign({ id: 'sup' + e.suppliers.length + 1, status: '合作中' }, s));
  for (const c of demo.customers) if (!e.customers.some(x => x.name === c.name)) e.customers.push(Object.assign({ id: 'cus' + e.customers.length + 1 }, c));
  const init = [
    ['DD20261225001', '长椭', 'M', 120], ['DD20261225001', '中椭', 'S', 86],
    ['DD20261225001', '细狗', 'XS', 45], ['DD20261225002', '中椭', 'M', 60],
    ['DD20261225002', '细狗', 'L', 32], ['DD20261225003', '短方', 'S', 74]
  ];
  for (const [code, shape, size, qty] of init) {
    const k = ERP.skuKey(code, shape, size);
    if (!e.stock[k]) ERP.stockChange(e, state, { code, shape, size, changeType: '期初入库', qty, sourceNo: '期初盘点-20261225' });
  }
  e.demoLoaded = true;
  ERP.opLog(e, state, '载入示例主数据', '雅之美美甲', '成功', `${created.length} 个商品、${e.suppliers.length} 个代工方`);
  return { loaded: true, goods: e.goods.length };
}

async function handleErpAction(e, body) {
  const s = state;
  switch (body.action) {
    case 'loadDemo': return loadDemoData(e, s);
    case 'saveGoods': return ERP.saveGoods(e, s, body.goods);
    case 'deleteGoods': return ERP.deleteGoods(e, s, body.id);
    case 'inbound': return ERP.inbound(e, s, body);
    case 'outbound': return ERP.outbound(e, s, body);
    case 'stocktaking': return ERP.stocktaking(e, s, body);
    case 'transitionOrder': return ERP.transitionOrder(e, s, body.orderNo, body.to, body);
    case 'markPrinted': return ERP.markPrinted(e, s, body.orderNo, body.waybill, body.info);
    case 'markFailed': return ERP.markFailed(e, s, body.orderNo, body.reason, body.info);
    case 'cancelWaybill': return ERP.cancelWaybill(e, s, body.orderNo, body.reason);
    case 'saveSupplier': {
      const rec = Object.assign({ id: body.id || 'sup' + Date.now().toString(36), status: '合作中' }, body.supplier);
      const i = e.suppliers.findIndex(x => x.id === rec.id);
      if (i >= 0) e.suppliers[i] = Object.assign({}, e.suppliers[i], rec); else e.suppliers.unshift(rec);
      ERP.opLog(e, s, '维护代工方', rec.name);
      return rec;
    }
    case 'deleteSupplier': e.suppliers = e.suppliers.filter(x => x.id !== body.id); ERP.opLog(e, s, '删除代工方', body.id); return { ok: true };
    case 'saveCustomer': {
      const rec = Object.assign({ id: body.id || 'cus' + Date.now().toString(36) }, body.customer);
      const i = e.customers.findIndex(x => x.id === rec.id);
      if (i >= 0) e.customers[i] = Object.assign({}, e.customers[i], rec); else e.customers.unshift(rec);
      ERP.opLog(e, s, '维护客户档案', rec.name);
      return rec;
    }
    case 'deleteCustomer': e.customers = e.customers.filter(x => x.id !== body.id); ERP.opLog(e, s, '删除客户档案', body.id); return { ok: true };
    case 'saveSubcontract': return ERP.saveSubcontract(e, s, body);
    case 'addMaterialFee': return ERP.addMaterialFee(e, s, body);
    case 'paySupplier': return ERP.paySupplier(e, s, body);
    case 'receiveCustomer': return ERP.receiveCustomer(e, s, body);
    case 'setUser': {
      const u = e.users.find(x => x.id === body.userId);
      if (!u) throw new Error('用户不存在');
      e.currentUser = u.id;
      ERP.opLog(e, s, '切换操作人', u.name, '成功', u.role);
      return u;
    }
    case 'saveUser': {
      const u = Object.assign({ id: body.id || 'u' + Date.now().toString(36), active: true }, body.user);
      const i = e.users.findIndex(x => x.id === u.id);
      if (i >= 0) e.users[i] = Object.assign({}, e.users[i], u); else e.users.push(u);
      ERP.opLog(e, s, '维护账号', u.name, '成功', u.role);
      return u;
    }
    case 'saveSettings': {
      e.settings = Object.assign({}, e.settings, body.settings, { feishu: Object.assign({}, e.settings.feishu, body.settings.feishu || {}) });
      ERP.opLog(e, s, '修改系统参数', '系统设置');
      return e.settings;
    }
    case 'buildStats': return { text: ERP.buildStats(e, s, body) };
    case 'syncFeishu': return ERP.syncFeishu(e, s, body.values);
    case 'backup': {
      const dir = path.join(DATA_DIR, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, 'yz_erp_backup_' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
      writeJSON(f, { version: '1.0', exportedAt: now(), orders: s.orders, logs: s.logs, settings: s.settings, apiConfig: s.apiConfig, erp: e });
      const files = fs.readdirSync(dir).filter(x => x.endsWith('.json')).sort();
      for (const old of files.slice(0, -30)) fs.unlinkSync(path.join(dir, old));
      ERP.opLog(e, s, '手动备份', path.basename(f));
      return { file: f, count: Math.min(files.length, 30) };
    }
    case 'restore': {
      const d = body.backup;
      if (!d || !d.erp) throw new Error('备份文件缺少 ERP 数据');
      s.orders = d.orders || []; s.logs = d.logs || []; s.settings = d.settings || s.settings;
      s.apiConfig = d.apiConfig || s.apiConfig; s.erp = ERP.ensureERP(d.erp);
      ERP.opLog(s.erp, s, '恢复备份', d.exportedAt || '未知时间');
      return { ok: true, orders: s.orders.length, goods: s.erp.goods.length };
    }
    default: throw new Error('未知 ERP 操作：' + action);
  }
}

/* ---------------- HTTP 服务 ---------------- */
function send(res, code, obj, type = 'application/json; charset=utf-8') {
  const body = typeof obj === 'string' ? obj : JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', c => { buf += c; if (buf.length > 20 * 1024 * 1024) reject(new Error('请求体过大')); });
    req.on('end', () => {
      try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { reject(new Error('JSON 格式错误')); }
    });
    req.on('error', reject);
  });
}
function serveStatic(res, file, type) {
  try { send(res, 200, fs.readFileSync(file, 'utf8'), type); }
  catch (e) { send(res, 404, 'Not found', 'text/plain; charset=utf-8'); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;
  if (req.method === 'OPTIONS') return send(res, 204, '');
  try {
    if (p === '/' || p === '/index.html') return serveStatic(res, path.join(ROOT, 'index.html'), 'text/html; charset=utf-8');
    if (p === '/config') return serveStatic(res, path.join(ROOT, 'config.html'), 'text/html; charset=utf-8');

    if (p === '/api/health') return send(res, 200, { ok: true, time: now(), platformCount: Object.keys(PLATFORMS).length });

    if (p === '/api/state' && req.method === 'GET') {
      return send(res, 200, {
        orders: state.orders || [], logs: state.logs || [],
        settings: state.settings, apiConfig: state.apiConfig, erp: state.erp,
        syncState, platforms: Object.fromEntries(Object.entries(PLATFORMS).map(([k, v]) => [k, { name: v.name, color: v.color, docs: v.docs, hint: v.hint }])),
        serverTime: Date.now()
      });
    }

    if (p === '/api/state' && req.method === 'POST') {
      const body = await readBody(req);
      if (Array.isArray(body.orders)) state.orders = body.replaceOrders ? body.orders : mergeOrders(state.orders || [], body.orders, true);
      if (Array.isArray(body.logs)) state.logs = body.logs;
      if (body.settings) state.settings = body.settings;
      if (body.apiConfig) state.apiConfig = body.apiConfig;
      if (body.erp) state.erp = ERP.ensureERP(Object.assign({}, state.erp, body.erp, { settings: Object.assign({}, state.erp.settings, body.erp.settings || {}) }));
      writeJSON(STATE_FILE, state);
      return send(res, 200, { ok: true, orders: state.orders.length });
    }

    if (p === '/api/orders/import' && req.method === 'POST') {
      const body = await readBody(req);
      const list = Array.isArray(body.orders) ? body.orders : [];
      state.orders = mergeOrders(state.orders || [], list, true);
      writeJSON(STATE_FILE, state);
      addSyncLog('导入订单', `导入 ${list.length} 单，当前共 ${state.orders.length} 单`);
      return send(res, 200, { ok: true, total: state.orders.length });
    }

    if (p === '/api/waybill' && req.method === 'POST') {
      const body = await readBody(req);
      const started = Date.now();
      const result = await getWaybill(body);
      const o = (state.orders || []).find(x => x.orderNo === body.orderNo);
      if (o) { o.waybill = result.waybill; o.simulated = result.simulated; writeJSON(STATE_FILE, state); }
      ERP.recordApiLog(state.erp, state, { apiType: 'submit', orderNo: body.orderNo, carrier: body.carrier, requestSummary: `收件 ${body.name || ''}`, responseCode: 'OK', message: result.simulated ? '模拟取号' : '电子面单取号成功', costMs: Date.now() - started });
      return send(res, 200, { ok: true, ...result });
    }

    if (p === '/api/erp' && req.method === 'GET') return send(res, 200, state.erp);
    if (p === '/api/erp/backup' && req.method === 'GET') {
      const backup = { version: '1.0', exportedAt: now(), orders: state.orders, logs: state.logs, settings: state.settings, apiConfig: state.apiConfig, erp: state.erp };
      return send(res, 200, backup);
    }
    if (p === '/api/erp' && req.method === 'POST') {
      const body = await readBody(req);
      const e = state.erp, action = body.action;
      const result = await handleErpAction(e, body);
      writeJSON(STATE_FILE, state);
      return send(res, 200, { ok: true, result, erp: e });
    }

    if (p === '/api/config' && req.method === 'GET') return send(res, 200, publicConfig());
    if (p === '/api/config' && req.method === 'POST') {
      const body = await readBody(req);
      config = applyConfig(config, body);
      writeJSON(CONFIG_FILE, config);
      log('配置已更新');
      return send(res, 200, { ok: true, config: publicConfig() });
    }

    let m = p.match(/^\/api\/sync\/([a-z_]+)$/);
    if (m && req.method === 'POST') return send(res, 200, await syncPlatform(m[1]));
    if (p === '/api/sync-all' && req.method === 'POST') { await syncAllEnabled(); return send(res, 200, { ok: true, syncState }); }

    return send(res, 404, { error: 'Not found' });
  } catch (e) {
    log('请求出错', p, e.message);
    return send(res, 500, { error: e.message || '服务器错误' });
  }
});

server.listen(PORT, HOST, () => {
  log(`快递打单工作台后端已启动：http://${HOST}:${PORT}`);
  log(`配置页：http://${HOST}:${PORT}/config`);
  log(`数据目录：${DATA_DIR}`);
  const enabled = Object.keys(config.platforms).filter(k => config.platforms[k].enabled);
  log('已启用平台：', enabled.length ? enabled.join(', ') : '暂无（前往配置页启用）');
});
