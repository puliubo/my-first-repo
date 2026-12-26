/**
 * 店铺平台订单适配器（配置驱动）
 * ------------------------------------------------------------
 * 所有平台订单统一映射为打单工作台的订单结构：
 * { platform, orderNo, name, fullPhone, phone, province, city, address,
 *   carrier, waybill, weight, inner, remark, status, createdAt, platformOrderId }
 *
 * 密钥只保存在服务端 config.json，绝不下发到浏览器。
 * 各平台接口字段与权限可能随官方升级变化，可在配置页调整 endpoint / method / 字段映射。
 */
const crypto = require('crypto');

const PLATFORMS = {
  taobao: {
    id: 'taobao', name: '淘宝 / 天猫', color: '#ff5000',
    docs: 'https://open.taobao.com/doc.htm?docId=101016&docType=1',
    hint: '需淘宝开放平台「已卖出的货品」类目权限；收货信息在 trade.fullinfo 中，通常为 AES 加密。',
    defaults: {
      enabled: false, authMode: 'top',
      endpoint: 'https://eco.taobao.com/router/rest',
      method: 'taobao.trades.sold.get',
      detailMethod: 'taobao.trade.fullinfo.get',
      fields: 'tid,status,buyer_nick,created,payment,receiver_name,receiver_mobile,receiver_address,title',
      appKey: '', appSecret: '', session: '',
      intervalMin: 5, fieldMap: {}, decrypt: { enabled: false, algorithm: 'aes-128-cbc', key: '', iv: '' }
    },
    // 淘宝 TOP 标准 MD5 签名
    sign(params, secret) {
      const keys = Object.keys(params).filter(k => params[k] !== '' && params[k] != null).sort();
      const str = keys.map(k => k + params[k]).join('');
      return crypto.createHash('md5').update(secret + str + secret).digest('hex').toUpperCase();
    },
    buildRequest(cfg) {
      const params = {
        method: cfg.method, app_key: cfg.appKey, session: cfg.session,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        format: 'json', v: '2.0', sign_method: 'md5', fields: cfg.fields,
        page_no: 1, page_size: 50
      };
      params.sign = this.sign(params, cfg.appSecret);
      return { url: cfg.endpoint, method: 'GET', query: params };
    },
    pickList(json) {
      return json?.trades_sold_get_response?.trades?.trade || json?.trades?.trade || [];
    },
    defaultsMap: {
      orderNo: ['tid', 'order_no'], name: ['receiver_name', 'buyer_nick'],
      fullPhone: ['receiver_mobile', 'buyer_phone'], address: ['receiver_address'],
      province: ['receiver_state'], city: ['receiver_city'],
      inner: ['title'], createdAt: ['created'], status: ['status']
    }
  },

  pinduoduo: {
    id: 'pinduoduo', name: '拼多多', color: '#e02e24',
    docs: 'https://open.pinduoduo.com/application/document/api?id=pdd.order.number.list.get',
    hint: '需「订单信息查询」权限；pdd.order.number.list.get 取单号，再用 pdd.order.information.get 取详情并解密。',
    defaults: {
      enabled: false, authMode: 'pdd',
      endpoint: 'https://open-api.pinduoduo.com/api/router',
      method: 'pdd.order.number.list.get',
      detailMethod: 'pdd.order.information.get',
      clientId: '', clientSecret: '', accessToken: '',
      intervalMin: 5, fieldMap: {}, decrypt: { enabled: true, algorithm: 'aes-128-cbc', key: '', iv: '' }
    },
    sign(params, secret) {
      const keys = Object.keys(params).filter(k => params[k] !== '' && params[k] != null).sort();
      const str = keys.map(k => k + params[k]).join('');
      return crypto.createHash('md5').update(secret + str + secret).digest('hex').toUpperCase();
    },
    buildRequest(cfg) {
      const params = {
        method: cfg.method, client_id: cfg.clientId, access_token: cfg.accessToken,
        timestamp: String(Math.floor(Date.now() / 1000)), data_type: 'JSON',
        page: 1, page_size: 50
      };
      params.sign = this.sign(params, cfg.clientSecret);
      return { url: cfg.endpoint, method: 'GET', query: params };
    },
    pickList(json) {
      return json?.order_number_list_get_response?.order_number_list ||
             json?.order_information_get_response?.order_info || [];
    },
    defaultsMap: {
      orderNo: ['order_sn', 'order_no'], name: ['receiver_name'],
      fullPhone: ['receiver_phone', 'encrypted_receiver_phone'],
      address: ['receiver_address', 'encrypted_receiver_address'],
      province: ['province'], city: ['city'], inner: ['goods_name'],
      createdAt: ['created_time'], weight: ['weight'], status: ['order_status']
    }
  },

  douyin: {
    id: 'douyin', name: '抖音电商', color: '#161823',
    docs: 'https://op.jinritemai.com/docs/api-docs/13/71',
    hint: '需抖店服务市场应用授权；订单列表 /order/list/，收货信息需按官方文档用 AES 解密。',
    defaults: {
      enabled: false, authMode: 'bearer',
      endpoint: 'https://openapi.douyin.com/order/list/',
      appKey: '', appSecret: '', accessToken: '',
      intervalMin: 5, fieldMap: {}, decrypt: { enabled: true, algorithm: 'aes-128-cbc', key: '', iv: '' }
    },
    buildRequest(cfg) {
      return {
        url: cfg.endpoint, method: 'GET',
        query: { app_key: cfg.appKey, page: 1, size: 50, order_status: 1 },
        headers: { 'access-token': cfg.accessToken }
      };
    },
    pickList(json) { return json?.data?.orders || json?.orders || json?.data?.list || []; },
    defaultsMap: {
      orderNo: ['order_id', 'order_no'], name: ['receiver_name'],
      fullPhone: ['receiver_phone', 'encrypted_phone'], address: ['address', 'receiver_address'],
      province: ['province'], city: ['city'], inner: ['product_name'],
      createdAt: ['create_time'], status: ['order_status']
    }
  },

  jd: {
    id: 'jd', name: '京东', color: '#e1251b',
    docs: 'https://opendoc.jd.com/jos_api/api/jd/order/search.html',
    hint: '需京东宙斯 POP 订单权限；支持 OAuth2 access_token。',
    defaults: {
      enabled: false, authMode: 'bearer',
      endpoint: 'https://api.jd.com/routerjson',
      method: 'jingdong.pop.order.get',
      appKey: '', appSecret: '', accessToken: '',
      intervalMin: 5, fieldMap: {}, decrypt: { enabled: false, algorithm: 'aes-128-cbc', key: '', iv: '' }
    },
    buildRequest(cfg) {
      return {
        url: cfg.endpoint, method: 'POST',
        body: { method: cfg.method, app_key: cfg.appKey, access_token: cfg.accessToken, page: 1, page_size: 50, '360buy_param_json': '{}' }
      };
    },
    pickList(json) {
      return json?.jingdong_pop_order_get_response?.order_list ||
             json?.jingdong_order_search_response?.order_info_list || [];
    },
    defaultsMap: {
      orderNo: ['order_id', 'order_sn'], name: ['receiver_name'],
      fullPhone: ['receiver_mobile', 'receiver_phone'], address: ['receiver_address'],
      province: ['receiver_state'], city: ['receiver_city'], inner: ['order_remark'],
      createdAt: ['order_create_time'], status: ['order_state']
    }
  },

  wechat_shop: {
    id: 'wechat_shop', name: '微信小店', color: '#07c160',
    docs: 'https://developers.weixin.qq.com/doc/store/shop/API/get_order_list.html',
    hint: '需微信小店 API 与 access_token（getAccessToken 接口获取）；订单列表 /channels/ec/order/list/get。',
    defaults: {
      enabled: false, authMode: 'bearer',
      endpoint: 'https://api.weixin.qq.com/channels/ec/order/list/get',
      appKey: '', appSecret: '', accessToken: '',
      intervalMin: 5, fieldMap: {}, decrypt: { enabled: false, algorithm: 'aes-128-cbc', key: '', iv: '' }
    },
    buildRequest(cfg) {
      return {
        url: cfg.endpoint, method: 'POST',
        query: { access_token: cfg.accessToken },
        body: { page_size: 50, status: 10 }
      };
    },
    pickList(json) { return json?.orders || json?.order_list || []; },
    defaultsMap: {
      orderNo: ['order_id', 'order_no'], name: ['receiver_name'],
      fullPhone: ['receiver_phone', 'receiver_tel'], address: ['address', 'receiver_address'],
      province: ['province'], city: ['city'], inner: ['product_name'],
      createdAt: ['create_time'], status: ['status']
    }
  },

  xiaohongshu: {
    id: 'xiaohongshu', name: '小红书', color: '#ff2442',
    docs: 'https://open.xiaohongshu.com/document',
    hint: '需小红书开放平台商家应用授权；按官方订单接口填写 endpoint 与字段映射。',
    defaults: {
      enabled: false, authMode: 'bearer',
      endpoint: 'https://openapi.xiaohongshu.com/api/orders/list',
      appKey: '', appSecret: '', accessToken: '',
      intervalMin: 5, fieldMap: {}, decrypt: { enabled: false, algorithm: 'aes-128-cbc', key: '', iv: '' }
    },
    buildRequest(cfg) {
      return {
        url: cfg.endpoint, method: 'GET',
        query: { page: 1, page_size: 50 },
        headers: { Authorization: 'Bearer ' + cfg.accessToken, 'X-App-Key': cfg.appKey }
      };
    },
    pickList(json) { return json?.data?.orders || json?.data?.list || json?.orders || []; },
    defaultsMap: {
      orderNo: ['order_id', 'order_no'], name: ['receiver_name'],
      fullPhone: ['receiver_phone', 'phone'], address: ['receiver_address', 'address'],
      province: ['province'], city: ['city'], inner: ['item_name'],
      createdAt: ['created_at', 'create_time'], status: ['status']
    }
  }
};

const CARRIER_ALIAS = {
  '顺丰': 'SF', '顺丰速运': 'SF', 'SF': 'SF',
  '中通': 'ZT', '中通快递': 'ZT', 'ZT': 'ZT',
  '圆通': 'YT', '圆通速递': 'YT', 'YT': 'YT',
  '韵达': 'YD', '韵达快递': 'YD', 'YD': 'YD',
  '申通': 'ST', '申通快递': 'ST', 'ST': 'ST',
  '极兔': 'JT', '极兔速递': 'JT', 'JT': 'JT',
  '京东': 'JD', '京东物流': 'JD', 'JD': 'JD',
  'EMS': 'EMS', '邮政': 'EMS'
};

function pick(obj, keys) {
  for (const k of keys || []) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return '';
}
function deepFind(obj, keys) {
  if (!obj || typeof obj !== 'object') return '';
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') {
      const r = deepFind(v, keys);
      if (r !== '') return r;
    }
  }
  return '';
}
function decryptValue(val, dcfg) {
  if (!dcfg || !dcfg.enabled || !val || typeof val !== 'string') return val;
  try {
    const key = /^[0-9a-fA-F]+$/.test(dcfg.key || '') ? Buffer.from(dcfg.key, 'hex') : Buffer.from(dcfg.key || '', 'utf8');
    const alg = dcfg.algorithm || 'aes-128-cbc';
    const iv = alg.includes('ecb') ? undefined : Buffer.from(dcfg.iv || '', 'utf8');
    const buf = Buffer.from(val, 'base64');
    const decipher = crypto.createDecipheriv(alg, key, iv);
    decipher.setAutoPadding(true);
    return Buffer.concat([decipher.update(buf), decipher.final()]).toString('utf8');
  } catch (e) {
    return val; // 解密失败时保留原值，交由配置页排查
  }
}
function normalizeOrder(platformId, raw, cfg) {
  const adapter = PLATFORMS[platformId];
  const fm = cfg.fieldMap || {};
  const get = field => deepFind(raw, [].concat(fm[field] || [], adapter.defaultsMap[field] || []));
  const dcfg = cfg.decrypt || {};
  const orderNo = String(get('orderNo') || '');
  const fullPhone = String(decryptValue(get('fullPhone'), dcfg)).replace(/\s/g, '');
  const address = String(decryptValue(get('address'), dcfg));
  const name = String(decryptValue(get('name'), dcfg));
  const createdRaw = get('createdAt');
  const createdAt = createdRaw ? (/^\d+$/.test(String(createdRaw)) ? (+createdRaw < 1e12 ? +createdRaw * 1000 : +createdRaw) : Date.parse(createdRaw)) : Date.now();
  let carrier = CARRIER_ALIAS[String(get('carrier') || '')] || cfg.defaultCarrier || 'SF';
  const weight = String(get('weight') || '');
  const inner = String(decryptValue(get('inner'), dcfg));
  const remark = String(decryptValue(get('remark'), dcfg));
  return {
    platform: platformId,
    platformOrderId: String(get('orderNo') || ''),
    orderNo: orderNo || ('PLT' + Date.now().toString(36)),
    name, fullPhone, phone: fullPhone.length >= 7 ? fullPhone.slice(0, 3) + '****' + fullPhone.slice(-4) : fullPhone,
    province: String(get('province') || ''), city: String(get('city') || ''), address,
    carrier, waybill: String(get('waybill') || ''),
    weight, inner, remark, status: 'pending',
    shopName: String(get('shopName') || cfg.shopName || '').trim(),
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
    source: 'api'
  };
}
async function httpRequest(spec, timeoutMs = 12000) {
  const url = new URL(spec.url);
  if (spec.query) Object.entries(spec.query).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  const opts = { method: spec.method || 'GET', headers: Object.assign({}, spec.headers) };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  opts.signal = ctl.signal;
  if (spec.body && spec.method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(spec.body);
  }
  try {
    const res = await fetch(url, opts);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { throw new Error('接口返回非 JSON：' + text.slice(0, 160)); }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return json;
  } finally { clearTimeout(timer); }
}
async function fetchPlatformOrders(platformId, cfg) {
  const adapter = PLATFORMS[platformId];
  if (!adapter) throw new Error('未知平台：' + platformId);
  const req = adapter.buildRequest(cfg);
  const json = await httpRequest(req);
  if (json.error_response) throw new Error(JSON.stringify(json.error_response));
  let list = adapter.pickList(json);
  if (!Array.isArray(list)) {
    // 自动探测响应中最像订单列表的数组，便于适配官方文档变更
    const arrays = [];
    (function scan(o, depth) {
      if (depth > 4 || !o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        if (Array.isArray(v) && v.length && typeof v[0] === 'object') arrays.push({ key: k, list: v });
        else if (v && typeof v === 'object') scan(v, depth + 1);
      }
    })(json, 0);
    const best = arrays.find(a => /order|trade|list/i.test(a.key)) || arrays[0];
    list = best ? best.list : [];
  }
  const sampleKeys = list.length ? Object.keys(list[0]).slice(0, 30) : [];
  return { orders: list.map(item => normalizeOrder(platformId, item, cfg)), sampleKeys, count: list.length };
}

module.exports = { PLATFORMS, fetchPlatformOrders, normalizeOrder, decryptValue, CARRIER_ALIAS };
