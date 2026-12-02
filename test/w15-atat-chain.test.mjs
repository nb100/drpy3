// W15 之一：R12 `二级:'*'` 的 @@ 名称/封面链（2026-12-02）。
// drpy2 categoryParse/searchParse 在 `rule.二级 === "*"` 时给 vod_id 追加
// `@@名称@@封面`，detailParse 的 '*' 分支再取回。drpy3 此前不追加 →
// 直连嗅探模式详情页标题恒「片名」、封面空。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Runtime, exposeRuntimeGlobals} from '../src/drpy3/index.js';

// 最小 HostEnv：pdfa 给 2 个列表项；pdfh/pd 按选择器回固定值
const ITEMS = [
    {name: '片一', pic: '/p/1.jpg', href: '/v/1.html'},
    {name: '片二', pic: '/p/2.jpg', href: '/v/2.html'},
];
function makeEnv() {
    let idx = 0;
    return {
        engine: 'test',
        version: 'w15',
        async req() {
            return {content: '', headers: {status: 'HTTP/1.1 200'}};
        },
        pdfh: (html, sel) => {
            // 单条 pf 取值：html 就是 ITEMS 里的对象序列化标记
            const m = /^ITEM(\d+)$/.exec(String(html));
            const it = m ? ITEMS[Number(m[1])] : null;
            if (!it) return '';
            if (sel === 'a&&Text' || sel === 'a&&title') return it.name;
            if (sel === 'img&&data-src') return it.pic;
            if (sel === 'a&&href') return it.href;
            return '';
        },
        pdfa: () => {
            idx = 0;
            return ITEMS.map((_, i) => `ITEM${i}`);
        },
        pd: (html, sel) => {
            const m = /^ITEM(\d+)$/.exec(String(html));
            const it = m ? ITEMS[Number(m[1])] : null;
            if (!it) return '';
            if (sel === 'a&&href') return it.href;
            if (sel === 'img&&data-src') return it.pic;
            return '';
        },
        pdfl: () => [],
        store: {get: () => undefined, set: () => {}, delete: () => {}},
        log: () => {},
        getProxy: async () => '',
        loadAsset: async () => '',
        env: {},
        action: false,
    };
}

test('W15-1 二级===* 时 vod_id 追加 @@名称@@封面', async () => {
    const rt = new Runtime(makeEnv());
    exposeRuntimeGlobals(rt);

    const src = await rt.load(`
export default {
  meta: {title: 'w15', host: 'https://a.com'},
  rule: {
    url: '/list/fyclass-fypage.html',
    '一级': 'ul li;a&&Text;img&&data-src;.note&&Text;a&&href',
    '二级': '*',
  },
};
`, {key: 'w15'});

    // 一级列表（custom pdfa/pdfh 提供固定 2 条）
    const page = await src.category('3', 1, false, {});
    const list = page.list;
    assert.equal(list.length >= 1, true, 'must parse at least 1 item');

    // vod_id 形状：URL@@名称@@封面
    const first = list[0];
    assert.match(first.vod_id, /^.*@@.*@@.*$/, 'vod_id must contain @@name@@pic');
    assert.equal(first.vod_id.endsWith('@@片一@@/p/1.jpg'), true,
        `vod_id=${first.vod_id} should end with @@片一@@/p/1.jpg`);
});

test('W15-2 detail(*) 从 @@ 取回名称，不再是「片名」占位', async () => {
    const rt = new Runtime(makeEnv());
    exposeRuntimeGlobals(rt);

    const src = await rt.load(`
export default {
  meta: {title: 'w15b', host: 'https://a.com'},
  rule: {
    url: '/list/fyclass-fypage.html',
    '一级': 'ul li;a&&Text;img&&data-src;.note&&Text;a&&href',
    '二级': '*',
  },
};
`, {key: 'w15b'});

    const r = await src.detail('https://a.com/v/1.html@@片一@@/p/1.jpg');
    const vod = r.list[0];
    assert.equal(vod.vod_name, '片一', '标题必须来自 @@ 段，不是占位「片名」');
    assert.equal(vod.vod_pic, '/p/1.jpg', '封面必须来自 @@ 段');
    assert.equal(vod.vod_play_url, '嗅探播放$https://a.com/v/1.html');
});
