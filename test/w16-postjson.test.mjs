// W16：R8 `searchUrl` 的 `;postjson` 后缀被 `#` 污染（2026-12-02）。
// 原实现：`url.split(';')[1].toLowerCase()` 拿到 'postjson#{%22kw%22:%22**%22}'
// （joinUrl 把 body 的 `"` 编码成 %22），与 'postjson' 永不相等 →
// 整条搜索降级成 GET，body 丢失，源返回空 data 且完全静默。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Runtime, exposeRuntimeGlobals} from '../src/drpy3/index.js';

/** 记录每次请求；返回可被 parseRule 解析的 HTML 列表 */
function makeEnv(seen) {
    return {
        engine: 'test',
        version: 'w16',
        async req(url, options) {
            seen.push({url: String(url), options: options || {}});
            return {
                content: '<ul><li><a href="/v/1.html">片一</a></li></ul>',
                headers: {status: 'HTTP/1.1 200'},
            };
        },
        pdfh: (html, sel) => {
            if (sel === 'a&&Text') return '片一';
            if (sel === 'a&&href') return '/v/1.html';
            return '';
        },
        pdfa: () => ['<li><a href="/v/1.html">片一</a></li>'],
        pd: (html, sel) => (sel === 'a&&href' ? '/v/1.html' : ''),
        pdfl: () => [],
        store: {get: () => undefined, set: () => {}, delete: () => {}},
        log: () => {},
        getProxy: async () => '',
        loadAsset: async () => '',
        env: {},
        action: false,
    };
}

test('W16-1 ;postjson# 后缀：判为 POST 且 body 是合法 JSON', async () => {
    const seen = [];
    const rt = new Runtime(makeEnv(seen));
    exposeRuntimeGlobals(rt);

    const src = await rt.load(`
export default {
  meta: {title: 'w16', host: 'https://api.x.com'},
  rule: {
    searchUrl: '/search?kw=**;postjson#{"kw":"**"}',
    '搜索': 'ul li;a&&Text;a&&href;;a&&href',
  },
};
`, {key: 'w16'});

    await src.search('关键词', false, 1);

    assert.equal(seen.length >= 1, true, 'search must issue a request');
    const req = seen[0];
    // ① URL 主体正确（不含 ;postjson# 段）
    assert.equal(req.url.includes(';postjson'), false,
        `request URL must not carry the ;postjson suffix, got ${req.url}`);
    assert.equal(/kw=/.test(req.url), true, 'kw 参数必须在 URL 里');
    // ② 方法必须是 POST（原 bug 降级成 GET）
    assert.equal(String(req.options.method || '').toUpperCase(), 'POST',
        ';postjson 必须判为 POST');
    // ③ body 是合法 JSON 对象（不是被 %22 污染的串）——data 是 object 即 JSON.parse 成功
    const data = req.options.data;
    assert.equal(typeof data, 'object', 'postjson 走 data 对象（不是 body 字符串）');
    assert.equal(data !== null, true);
    // 「**」在 body 里同样是关键词占位符（replaceAll 作用于整条 searchUrl，
    // 与 drpy2 同语义）——这也是 `;postjson#{"kw":"**"}` 这种写法的本意
    assert.equal(data.kw, '关键词', 'body 里的 ** 被替换成关键词');
    assert.equal(JSON.stringify(data).includes('%22'), false,
        'data 序列化后不能出现 %22（说明没被 joinUrl 转义）');
});

test('W16-2 普通 ;post 后缀仍然走 POST + 字符串 body', async () => {
    const seen = [];
    const rt = new Runtime(makeEnv(seen));
    exposeRuntimeGlobals(rt);

    const src = await rt.load(`
export default {
  meta: {title: 'w16b', host: 'https://api.x.com'},
  rule: {
    searchUrl: '/search?kw=**;post#kw=**&page=1',
    '搜索': 'ul li;a&&Text;a&&href;;a&&href',
  },
};
`, {key: 'w16b'});

    await src.search('词', false, 1);
    const req = seen[0];
    assert.equal(String(req.options.method || '').toUpperCase(), 'POST');
    // body 里的 ** 同样被替换（整条 searchUrl 做 replaceAll）
    assert.equal(String(req.options.body || ''), 'kw=词&page=1',
        ';post 的 body 是 # 后原文（** 替换、不做 URL 编码）');
});

test('W16-3 无后缀时仍走 GET（不误改）', async () => {
    const seen = [];
    const rt = new Runtime(makeEnv(seen));
    exposeRuntimeGlobals(rt);

    const src = await rt.load(`
export default {
  meta: {title: 'w16c', host: 'https://api.x.com'},
  rule: {
    searchUrl: '/search?kw=**',
    '搜索': 'ul li;a&&Text;a&&href;;a&&href',
  },
};
`, {key: 'w16c'});

    await src.search('词', false, 1);
    const req = seen[0];
    assert.equal(req.options.method === undefined || String(req.options.method).toUpperCase() === 'GET', true,
        '无后缀必须是 GET');
});
