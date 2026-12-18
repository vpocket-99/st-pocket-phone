import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeStickerPacks, parseStickerImport, removeStickerPack, restoreStickerPacks, setStickerPackEnabled, stickerCatalog, stickerUrl } from '../stickers.js';

const heart = 'https://example.org/heart.jpg';
const look = 'https://example.org/cat.gif?size=2&v=3';
const rows = [
    { meaning: '比心', url: heart, category: '猫' },
    { meaning: ' 偷看 ', url: look, category: '猫' },
];

test('JSON files and pasted JSON use categories, with a filename fallback and plain meanings', () => {
    const source = JSON.stringify([...rows, { meaning:'good job', url:heart }]);
    const packs = parseStickerImport('\uFEFF'+source, '开心.json');
    assert.deepEqual(packs.map(p=>p.name), ['猫','开心']);
    assert.equal(parseStickerImport(source)[0].name, '猫');
    assert.deepEqual([...stickerCatalog(packs)], [['比心',heart],['偷看',look],['good job',heart]]);
    assert.deepEqual(restoreStickerPacks(JSON.parse(JSON.stringify(packs))), packs);
    const character = {};
    setStickerPackEnabled(character, '开心', false);
    assert.deepEqual([...stickerCatalog(packs, character).keys()], ['比心','偷看']);
    assert.equal(stickerCatalog(packs, {}).size, 3);
});

test('copied Markdown, flattened links and plain lines preserve the first label and map each URL once', () => {
    for (const source of [
        `这狗生表情包  无意义 [${heart}](${heart}) 拉粑粑 [${look}](${look})`,
        `这狗生表情包 无意义 ${heart} 拉粑粑 ${look}`,
        `这狗生表情包\r\n无意义：${heart}\r\n拉粑粑 <${look}>`,
        `这狗生表情包\n[无意义](${heart}) ![拉粑粑](${look})`,
    ]) {
        const packs = parseStickerImport(source);
        assert.equal(packs[0].name, '这狗生表情包');
        assert.deepEqual([...stickerCatalog(packs)], [['无意义',heart],['拉粑粑',look]]);
    }
    assert.equal(stickerCatalog(parseStickerImport('good job ' + heart)).get('good job'), heart);
});

test('same-name updates merge, the most recent enabled pack wins conflicts, and turning it off restores the older picture', () => {
    const first = parseStickerImport(JSON.stringify(rows));
    const second = parseStickerImport('狗\n比心 ' + look);
    const merged = mergeStickerPacks(first, second);
    assert.equal(stickerCatalog(merged).get('比心'), look);
    assert.equal(stickerCatalog(merged).size, 2);
    const character = {};
    setStickerPackEnabled(character, '狗', false);
    assert.equal(stickerCatalog(merged, character).get('比心'), heart);
    assert.equal(stickerCatalog(merged, {}).get('比心'), look);
    const updated = mergeStickerPacks(merged, parseStickerImport('猫\n偷看 ' + heart));
    assert.equal(updated.length, 2);
    assert.deepEqual([...stickerCatalog(updated)], [['比心',heart],['偷看',heart]]);
    assert.deepEqual(mergeStickerPacks(updated, updated), updated);
});

test('shared pack upgrades preserve opt-outs, deletion clears them and legacy global flags cannot turn off new cards', () => {
    const [cat] = parseStickerImport(JSON.stringify(rows));
    const library = restoreStickerPacks([{...cat,enabled:false}]);
    assert.equal(stickerCatalog(library, {}).size, 2);
    const a = { nickname:'A' }, b = { nickname:'B' };
    setStickerPackEnabled(a, '猫', false);
    const settings = {stickerPacks:mergeStickerPacks(library,parseStickerImport('猫\n跳舞 '+heart)),characterOverrides:{a,b}};
    assert.equal(stickerCatalog(settings.stickerPacks, a).size, 0);
    assert.equal(stickerCatalog(settings.stickerPacks, b).size, 3);
    setStickerPackEnabled(b, '猫', false);
    removeStickerPack(settings,'猫');
    assert.deepEqual(settings, {stickerPacks:[],characterOverrides:{a:{nickname:'A'}, b:{nickname:'B'}}});
    assert.equal(stickerCatalog(library,a).size, 2);
});

test('invalid input cannot smuggle links or markup into descriptions or use active content as images', () => {
    for (const url of ['javascript:alert(1)', 'data:image/svg+xml,x', 'file:///private', '//x', 'https://u:p@example.org', heart+'" onerror="bad']) {
        assert.equal(stickerUrl(url), '');
        assert.throws(()=>parseStickerImport(JSON.stringify([...rows,{meaning:'bad',url}])), /第 3 条/);
    }
    for (const meaning of ['',null,'<img>',heart,'{{user}}','a\nb']) {
        assert.throws(()=>parseStickerImport(JSON.stringify([{meaning,url:heart}])), /第 1 条/);
    }
    assert.throws(()=>parseStickerImport('[]'), /JSON/);
    assert.throws(()=>parseStickerImport('[{', 'x.json'), /JSON/);
    assert.throws(()=>parseStickerImport(heart), /描述/);
    assert.throws(()=>parseStickerImport('笑 ' + heart + ' 哭'), /最后/);
    assert.throws(()=>restoreStickerPacks([{name:'猫',items:[{meaning:'猫',url:'javascript:x'}]}]));
});

test('my picker and each character filter independently, including removal and reimport',()=>{
    const packs=parseStickerImport(JSON.stringify(rows));
    const userStickerSettings={}, character={};
    const settings={stickerPacks:packs, userStickerSettings, characterOverrides:{a:character}};
    setStickerPackEnabled(character,'猫',false);
    assert.equal(stickerCatalog(packs,userStickerSettings).size,2);
    assert.equal(stickerCatalog(packs,character).size,0);
    setStickerPackEnabled(userStickerSettings,'猫',false);
    setStickerPackEnabled(character,'猫',true);
    assert.equal(stickerCatalog(packs,userStickerSettings).size,0);
    assert.equal(stickerCatalog(packs,character).size,2);
    removeStickerPack(settings,'猫');
    assert.deepEqual(userStickerSettings,{});
    assert.equal(stickerCatalog(packs,userStickerSettings).size,2);
});
