// W14：R11 detailUrl 的 fyclass 占位符（2026-12-02）。
// drpy2 的 detail(vod_url) 里 `fyclass = tmp[0]` 后 replaceAll('fyclass', fyclass)；
// drpy3 此前恒替换成空串 → CMS 类源详情 URL 变 /voddetail//123.html 必 404。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Runtime, exposeRuntimeGlobals} from '../src/drpy3/index.js';

/** 最小 HostEnv：req 记录 URL 并返回固定体 */
function makeEnv(seen) {
    return {
        engine: 'test',
        version: 'w14',
        async req(url) {
            seen.push(String(url));
            return {content: '<h1>标题</h1><div class="c">简介</div>', headers: {status: 'HTTP/1.1 200'}};
        },
        pdfh: (html, sel) => {
            const m = String(html).match(new RegExp(`<${sel.split('&&')[0]}[^>]*>([^<]*)`));
            return m ? m[1] : '';
        },
        pdfa: () => [],
        pd: (html, sel, base) => sel,
        pdfl: () => [],
        store: {get: () => undefined, set: () => {}, delete: () => {}},
        log: () => {},
        getProxy: async () => '',
        loadAsset: async () => '',
        env: {},
        action: false,
    };
}

test('W14 detailUrl 的 fyclass 占位符用分类段替换（drpy2 同语义）', async () => {
    const seen = [];
    const rt = new Runtime(makeEnv(seen));
    exposeRuntimeGlobals(rt);

    const src = await rt.load(`
export default {
  meta: {title: 'w14', host: 'https://a.com'},
  rule: {
    detailUrl: '/voddetail/fyclass/fyid.html',
    '二级': {title: 'h1&&Text', content: '.c&&Text'},
  },
};
`, {key: 'w14'});

    // 分类页给的 vod_id 形状是「分类$id」
    const r = await src.detail('3$123');
    // 断言：请求 URL 是 /voddetail/3/123.html（fyclass=3，fyid=123）
    assert.equal(seen.length >= 1, true, 'must request detail page');
    assert.equal(seen[0], 'https://a.com/voddetail/3/123.html');
    // 详情结构完整（字段值由宿主 pdfh 决定，本用例只锁 URL 断链修复）
    const vod = r.list[0];
    assert.equal(typeof vod.vod_name, 'string');
    assert.equal(vod.vod_id, '3$123', 'vod_id 回显原始全文');
});

test('W14 无「分类$」前缀时 fyclass 为空串（不误填）', async () => {
    const seen = [];
    const rt = new Runtime(makeEnv(seen));
    exposeRuntimeGlobals(rt);

    const src = await rt.load(`
export default {
  meta: {title: 'w14b', host: 'https://a.com'},
  rule: {
    detailUrl: '/voddetail/fyclass/fyid.html',
    '二级': {title: 'h1&&Text'},
  },
};
`, {key: 'w14b'});

    await src.detail('123');
    assert.equal(seen[0], 'https://a.com/voddetail//123.html',
        '无分类前缀时 fyclass 保持空（与 drpy2 一致）');
});
