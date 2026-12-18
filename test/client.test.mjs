import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const clientPath = new URL('../client.js', import.meta.url);
const source = fs.readFileSync(clientPath, 'utf8');

test('client module registers its slots, locale keys, and renderable page', async () => {
  const fakeReact = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat(Infinity) };
    },
    useState(initial) { return [initial, () => {}]; },
    useRef(initial) { return { current: initial }; },
    useEffect() {},
  };

  let loaded = null;
  globalThis.window = {
    __ModuleLoader__: {
      load(spec) {
        loaded = {
          id: spec.id,
          exports: spec.factory((name) => {
            if (name === 'react') return fakeReact;
            throw new Error(`unexpected client require: ${name}`);
          }),
        };
      },
    },
  };
  try {
    await import(`${clientPath.href}?test=${Date.now()}`);
  } finally {
    delete globalThis.window;
  }

  assert.equal(loaded?.id, 'dsh-audio-converter');
  assert.deepEqual(loaded.exports.inject, ['slots', 'locale']);

  const dictionaries = {};
  const registrations = [];
  const mockCtx = {
    effect(fn) { return fn(); },
    locale: {
      register(namespace, dicts) { dictionaries[namespace] = dicts; return () => {}; },
      bind(namespace) {
        return (key) => dictionaries[namespace]?.zh?.[key] ?? dictionaries[namespace]?.en?.[key] ?? key;
      },
    },
    slots: {
      inject(slotName, cb) { cb(); },
      register(options, component) { registrations.push({ options, component }); return () => {}; },
    },
  };
  loaded.exports.apply(mockCtx);

  assert.equal(Object.keys(dictionaries).length, 1);
  const dicts = Object.values(dictionaries)[0];
  const keysUsed = new Set();
  for (const match of source.matchAll(/\bt\('([^']+)'\)/g)) keysUsed.add(match[1]);
  for (const key of [
    'format.mp3', 'format.flac', 'format.wav', 'format.m4a', 'format.aac', 'format.ogg',
    'format.opus', 'format.wma', 'format.original',
    'bitrate.320', 'bitrate.256', 'bitrate.192', 'bitrate.128',
  ]) keysUsed.add(key);
  const missing = [...keysUsed].filter((key) => !(key in dicts.zh) || !(key in dicts.en));
  assert.deepEqual(missing, []);

  const sidebarReg = registrations.find((registration) => registration.options.name === 'sidebar.panellist');
  const mainReg = registrations.find((registration) => registration.options.name === 'main');
  assert.equal(sidebarReg?.options.id, 'audio-converter');
  assert.equal(mainReg?.options.key, 'audio-converter');
  assert.equal(typeof mainReg?.component, 'function');

  const icon = sidebarReg.component({ size: 18, active: true });
  assert.equal(icon.type, 'svg');
  assert.equal(icon.props.viewBox, '0 0 36 36');

  const injected = mainReg.options.inject ? mainReg.options.inject() : {};
  const tree = mainReg.component(injected);
  const serialized = JSON.stringify(tree, (key, value) => (typeof value === 'function' ? '[fn]' : value));
  assert.equal(tree.type, 'div');
  assert.match(serialized, /音频格式转换/);
  assert.match(serialized, /开始转换/);
  assert.match(serialized, /输出格式/);
  assert.match(serialized, /dac-page/);
  assert.match(serialized, /--dsw-alias-/);
});
