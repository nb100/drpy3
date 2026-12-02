// W17：R6 补齐的 6 个 drpy2 规则字段（2026-12-02）。
// 表驱动：图片来源 / 图片替换 / 搜索编码 / 重定向 / tab_exclude / double。
// 每例断言具体输出值（不是「不崩」）。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Runtime, exposeRuntimeGlobals} from '../src/drpy3/index.js';

const ITEMS = [
    {name: '片一', pic: '/p/1.jpg', href: '/v/1.html'},
    {name: '片二', pic: 'http://other/2.jpg', href: '/v/2.html'},
];

function makeEnv(seen, opts = {}) {
    return {
        engine: 'test',
        version: 'w17',
        async req(url) {
            seen.push(String(url));
            return {content: opts.html || '<h1>T</h1>', headers: {status: 'HTTP/1.1 200'}};
        },
        pdfh: (html, sel) => {
            if (opts.pdfh) {
                const r = opts.pdfh(html, sel);
                if (r !== undefined) return r;
            }
            const m = /^ITEM(\d+)$/.exec(String(html));
            const it = m ? ITEMS[Number(m[1])] : null;
            if (!it) return '';
            if (sel === 'a&&Text') return it.name;
            if (sel === 'img&&data-src') return it.pic;
            if (sel === 'a&&href') return it.href;
            return '';
        },
        pdfa: (html, sel) => (opts.pdfa ? opts.pdfa(html, sel) : ITEMS.map((_, i) => `ITEM${i}`)),
        pd: (html, sel) => {
            const m = /^ITEM(\d+)$/.exec(String(html));
            const it = m ? ITEMS[Number(m[1])] : null;
            if (!it) return '';
            if (sel === 'a&&href') return it.href;
            if (sel === 'img&&data-src') return it.pic;
            return '';
        },
        pdfl: opts.pdfl || (() => []),
        store: {get: () => undefined, set: () => {}, delete: () => {}},
        log: () => {},
        getProxy: async () => '',
        loadAsset: async () => '',
        env: {},
        action: false,
    };
}

const LIST_RULE = 'ul li;a&&Text;img&&data-src;.note&&Text;a&&href';

test('R6-1 图片来源：相对封面拼前缀，http 开头的保持不变', async () => {
    const rt = new Runtime(makeEnv([]));
    exposeRuntimeGlobals(rt);
    const src = await rt.load(`
export default {
  meta: {title: 'pic', host: 'https://a.com'},
  rule: {
    url: '/list/fyclass-fypage.html',
    '一级': '${LIST_RULE}',
    '二级': '*',
    图片来源: 'https://cdn.x.com',
  },
};
`, {key: 'pic'});
    const page = await src.category('1', 1, false, {});
    assert.equal(page.list[0].vod_pic, 'https://cdn.x.com/p/1.jpg',
        '相对封面必须拼上 图片来源 前缀');
    assert.equal(page.list[1].vod_pic, 'http://other/2.jpg',
        '已是 http 的封面不能被拼前缀');
});

test('R6-2 图片替换：from=>to 作用在封面上', async () => {
    const rt = new Runtime(makeEnv([]));
    exposeRuntimeGlobals(rt);
    const src = await rt.load(`
export default {
  meta: {title: 'rep', host: 'https://a.com'},
  rule: {
    url: '/list/fyclass-fypage.html',
    '一级': '${LIST_RULE}',
    '二级': '*',
    图片替换: 'http://other=>https://cdn.y',
  },
};
`, {key: 'rep'});
    const page = await src.category('1', 1, false, {});
    assert.equal(page.list[1].vod_pic, 'https://cdn.y/2.jpg',
        '封面 URL 的 from 段必须被替换成 to');
});

test('R6-3 搜索编码：关键词经 encodeStr 转码后再拼 URL', async () => {
    const seen = [];
    const rt = new Runtime(makeEnv(seen));
    exposeRuntimeGlobals(rt);
    const src = await rt.load(`
export default {
  meta: {title: 'enc', host: 'https://a.com'},
  rule: {
    searchUrl: '/search?wd=**',
    '搜索': 'ul li;a&&Text;a&&href;;a&&href',
    search_encoding: 'gbk',
  },
};
`, {key: 'enc'});
    await src.search('中', false, 1);
    const u = String(seen[0] || '');
    // GBK 的「中」= %D6%D0；encodeStr 产出 %XX 形态（大小写不敏感），
    // 不能 decodeURIComponent（GBK 字节不是合法 UTF-8）
    assert.equal(/%D6%D0/i.test(u), true,
        `搜索 URL 必须是 GBK 编码后的关键词，实际 ${u}`);
});

test('R6-4 重定向：js: 片段产出的 html 替换原响应体', async () => {
    const seen = [];
    const rt = new Runtime(makeEnv(seen, {
        html: '<h1>旧</h1>',
        pdfh: (html, sel) => (sel === 'h1&&Text' ? (/旧/.test(html) ? '旧标题' : '新标题') : ''),
    }));
    exposeRuntimeGlobals(rt);
    const src = await rt.load(`
export default {
  meta: {title: 'redir', host: 'https://a.com'},
  rule: {
    detailUrl: '/d/fyid.html',
    '二级': {title: 'h1&&Text'},
    重定向: 'js:input = "<h1>新</h1>";',
  },
};
`, {key: 'redir'});
    const r = await src.detail('1');
    assert.equal(r.list[0].vod_name, '新标题',
        '重定向片段替换 html 后，字段必须从新 html 解析');
});

test('R6-5 tab_exclude：命中正则的线路被跳过，重名追加序号', async () => {
    const rt = new Runtime(makeEnv([], {
        pdfa: (html, sel) => {
            // tabs 选择器返回线路节点；lists 返回空
            if (String(sel).includes('tab') || String(sel) === '.tabs a') {
                return ['线路一', '猜你喜欢', '线路一'];
            }
            return [];
        },
        pdfh: (html, sel) => (sel === 'body&&Text' ? String(html) : ''),
        pdfl: () => [],
    }));
    exposeRuntimeGlobals(rt);
    const src = await rt.load(`
export default {
  meta: {title: 'tabx', host: 'https://a.com'},
  rule: {
    detailUrl: '/d/fyid.html',
    tab_exclude: '猜你|喜欢',
    '二级': {title: 'h1&&Text', tabs: '.tabs a', lists: '.pl li'},
  },
};
`, {key: 'tabx'});
    const r = await src.detail('1');
    const from = String(r.list[0].vod_play_from).split('$$$');
    assert.equal(from.includes('猜你喜欢'), false, '命中 tab_exclude 的线路必须被跳过');
    assert.equal(from.length, 2, `保留 2 条同名线路，实际 ${JSON.stringify(from)}`);
    assert.equal(from[1], '线路一2', '重名线路必须追加序号');
});

test('R6-6 double：homeVod 条目带播放信息（ID 即地址）', async () => {
    const rt = new Runtime(makeEnv([]));
    exposeRuntimeGlobals(rt);
    const src = await rt.load(`
export default {
  meta: {title: 'dbl', host: 'https://a.com'},
  rule: {
    url: '/list/fyclass-fypage.html',
    '一级': '${LIST_RULE}',
    '二级': '*',
    推荐: '${LIST_RULE}',
    double: true,
  },
};
`, {key: 'dbl'});
    const r = await src.homeVod('');
    assert.equal(r.list.length >= 1, true, 'homeVod 必须有条目');
    // 二级='*' 时 vod_id 形如 `<url>@@名称@@封面`；double 的播放地址取 @@ 前
    assert.equal(r.list[0].vod_play_url, '正片$/v/1.html',
        `double 时取 vod_id 的 URL 段当播放地址，实际 ${r.list[0].vod_play_url}`);
    assert.equal(r.list[0].vod_play_from, '道长在线');
});
