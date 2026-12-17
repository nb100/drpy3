// 实时弹幕钩子（FongMi 新格式）：ctx.danmakuUrl + danmaku(ctx,id,emit) +
// startDanmaku/stopDanmaku + __dr3EmitDanmaku 事件回推。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Runtime} from '../src/drpy3/index.js';

const HOST_ENV = {
    req: async (url) => ({content: `resp:${url}`, headers: {}}),
    pdfh: (h, p) => '',
    pdfa: () => [],
    pd: () => '',
};

function captureEmit() {
    const events = [];
    const prev = globalThis.__dr3EmitDanmaku;
    globalThis.__dr3EmitDanmaku = (token, event) => events.push({token, event});
    return {
        events,
        restore() {
            if (prev === undefined) delete globalThis.__dr3EmitDanmaku;
            else globalThis.__dr3EmitDanmaku = prev;
        },
    };
}

test('danmaku：ctx.danmakuUrl 产出 spider:// 哨兵 URL（key/id 均编码）', async () => {
    const rt = new Runtime(HOST_ENV);
    const src = await rt.load({
        meta: {title: 'DM'},
        play(ctx) {
            return {parse: 0, url: 'http://x/a.m3u8', danmaku: [{name: '实时', url: ctx.danmakuUrl('kuaishou:abc')}]};
        },
    }, {key: 'site key/1'});
    const r = await src.play('', '');
    assert.match(r.danmaku[0].url, /^spider:\/\//);
    assert.equal(r.danmaku[0].url,
        'spider://site%20key%2F1/kuaishou%3Aabc?engine=drpy3');
});

test('danmaku：startDanmaku 调钩子 + emit 回推事件 + stopDanmaku 调停止函数', async () => {
    const cap = captureEmit();
    try {
        const rt = new Runtime(HOST_ENV);
        let stopped = 0;
        let seenCtx = null;
        const src = await rt.load({
            meta: {title: 'DM'},
            danmaku(ctx, id, emit) {
                seenCtx = {stage: ctx.stage, input: ctx.input, id};
                emit({state: 'ready'});
                emit({text: 'hello', color: 0xffffff, size: 20, type: 1});
                return () => { stopped++; };
            },
        }, {key: '_dm'});
        const started = await src.startDanmaku('live-1', 'tok-1');
        assert.equal(started, true);
        assert.deepEqual(seenCtx, {stage: 'danmaku', input: 'live-1', id: 'live-1'});
        assert.deepEqual(cap.events, [
            {token: 'tok-1', event: {state: 'ready'}},
            {token: 'tok-1', event: {text: 'hello', color: 0xffffff, size: 20, type: 1}},
        ]);
        assert.equal(src.stopDanmaku('tok-1'), true);
        assert.equal(stopped, 1);
        // 重复退订幂等
        assert.equal(src.stopDanmaku('tok-1'), true);
        assert.equal(stopped, 1);
    } finally {
        cap.restore();
    }
});

test('danmaku：多次订阅按 token 隔离停止函数', async () => {
    const cap = captureEmit();
    try {
        const rt = new Runtime(HOST_ENV);
        const stops = [];
        const src = await rt.load({
            meta: {title: 'DM'},
            danmaku(ctx, id, emit) {
                emit({text: id});
                const key = id;
                return () => stops.push(key);
            },
        }, {key: '_dm2'});
        await src.startDanmaku('a', 't1');
        await src.startDanmaku('b', 't2');
        assert.deepEqual(cap.events, [
            {token: 't1', event: {text: 'a'}},
            {token: 't2', event: {text: 'b'}},
        ]);
        src.stopDanmaku('t2');
        assert.deepEqual(stops, ['b']);
        src.stopDanmaku('t1');
        assert.deepEqual(stops, ['b', 'a']);
    } finally {
        cap.restore();
    }
});

test('danmaku：无钩子 / 钩子未同步返回停止函数 → 结构化报错', async () => {
    const rt = new Runtime(HOST_ENV);
    const noHook = await rt.load({meta: {title: 'N'}}, {key: '_n'});
    await assert.rejects(() => noHook.startDanmaku('x', 't'), (e) => {
        assert.equal(e.stage, 'danmaku');
        assert.match(e.error, /danmaku/);
        return true;
    });
    const bad = await rt.load({meta: {title: 'B'}, danmaku() { return Promise.resolve(); }}, {key: '_b'});
    await assert.rejects(() => bad.startDanmaku('x', 't'), (e) => {
        assert.equal(e.stage, 'danmaku');
        assert.match(e.error, /同步返回停止函数/);
        return true;
    });
});
