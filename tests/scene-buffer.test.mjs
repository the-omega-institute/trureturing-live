import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../site/assets/gl-engine.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(source, {window});

// Capture exactly what syncTruthDag would send to WebGL, without requiring a GPU.
function capture() {
  const scene = Object.create(window.TrureGL.prototype);
  const buffers = {};
  let current;
  scene.geo = {starVbo:'stars', dagEdgeVbo:'edges', nebulaVbo:'halos'};
  scene.gl = {
    bindBuffer(_, id) { current = id; },
    bufferData(_, data) { buffers[current] = Array.from(data); }
  };
  return {scene, buffers};
}

test('only catalogue records reach the shared star buffer and edges use their endpoints', () => {
  const {scene, buffers} = capture();
  const stars = [[0,0,0,0,1,2,0], [10,0,0,0,2,3,1]];
  const clusters = [{id:0, center:[0,0,0]}];
  const edges = [[0,1,0], [1,3,0]];
  const record = {area:'graph', verdict:'proved'};
  const frontier = {stars:[[.02,0,0,0,1,0], null, [.03,0,0,0,0,0]]};
  scene.syncTruthDag(stars, edges, clusters, null, null, false, [record], frontier);
  assert.equal(scene.geo.starCount, 5);
  assert.equal(buffers.stars.length, 5 * 10);
  assert.equal(buffers.edges.length, 2 * 9);
  assert.deepEqual(buffers.edges.slice(0,3), buffers.stars.slice(0,3));
  assert.deepEqual(buffers.edges.slice(9,12), buffers.stars.slice(10,13));
  const lantern = scene.getLanternStars()[0];
  assert.equal(lantern.rec, record);
  assert.deepEqual(buffers.stars.slice(20,23), [lantern.wx,lantern.wy,lantern.wz].map(Math.fround));
  assert.equal(scene.frontierStars[1], null);
  for (const [index,offset] of [[0,30],[2,40]]) {
    const position = Array.from(scene.frontierStars[index]).slice(0,3).map(Math.fround);
    assert.deepEqual(buffers.stars.slice(offset,offset+3), position);
  }
  scene.syncTruthDag([], [], [], null, null, false);
  assert.deepEqual(buffers, {stars:[], edges:[], halos:[]});
  assert.equal(scene.frontierStars.length, 0);
  assert.equal(scene.getLanternStars().length, 0);
});

test('a stable frame reuses its GPU buffers and equal-sized replacements refresh coordinates', () => {
  const {scene,buffers} = capture();
  const {stars,edges,clusters} = {stars:[[5,6,7,0,0,1]], edges:[], clusters:[{id:0, center:[0,0,0]}]};
  scene.syncTruthDag(stars,edges,clusters);
  const original = buffers.stars;
  scene.syncTruthDag(stars,edges,clusters);
  assert.equal(buffers.stars,original);
  scene.syncTruthDag([[8,6,7,0,0,1]],edges,clusters);
  assert.notDeepEqual(buffers.stars,original);
});

test('the published graph uploads exactly one point per sampled module', async () => {
  const {scene, buffers} = capture();
  const graph = JSON.parse(await readFile(new URL('../site/data/truth-nebula.v1.json', import.meta.url)));
  scene.syncTruthDag(graph.stars, graph.edges, graph.clusters);
  assert.equal(scene.geo.starCount, graph.counts.sampled_stars);
  assert.ok(scene.geo.dagEdgeCount > 0 && scene.geo.dagEdgeCount <= 2 * graph.edges.length);
  assert.ok(buffers.stars.every(Number.isFinite));
});

test('station close-ups and honeycomb hulls keep finite unit normals and bounded geometry', async () => {
  const context = vm.createContext({window: {}});
  for (const file of ['station-models.js', 'frontier.js']) {
    const code = await readFile(new URL('../site/assets/' + file, import.meta.url), 'utf8');
    vm.runInContext(code, context);
  }
  // Exercise the same builders as WebGL without exporting internals in the browser.
  vm.runInContext(source.replace('window.TrureGL = TrureGL;', 'window.build = buildWorldGeometries;'), context);
  let buffer;
  const geo = context.window.build({
    createBuffer: () => ({}),
    bindBuffer(_, next) { buffer = next; },
    bufferData(_, data) { buffer.data = data; }
  });
  function checkMesh(mesh) {
    const data = mesh.vbo.data;
    assert.equal(data.length, mesh.vertCount * 7);
    assert.equal(mesh.vertCount % 3, 0);
    assert.ok(data.every(Number.isFinite));
    for (let i = 0; i < data.length; i += 7) {
      const length = Math.hypot(data[i + 3], data[i + 4], data[i + 5]);
      assert.ok(Math.abs(length - 1) < 1e-4, 'unit normal at vertex ' + i / 7);
    }
  }
  for (const key of ['dirCore','dirRing','verification','resShell','stuInner','plinth']) checkMesh(geo[key]);
  assert.ok(geo.dirCore.vertCount / 3 >= 500 && geo.dirCore.vertCount / 3 < 1000);
  assert.ok(geo.dirRing.vertCount / 3 >= 10000 && geo.dirRing.vertCount / 3 < 20000);
  const triangleCount = parts => parts.reduce((sum, part) => sum + part.mesh.vertCount / 3, 0);
  for (const [id, limit] of [['review', 16000], ['outreach', 3000], ['verification', 5000]]) {
    const parts = geo.stationModels[id].parts;
    for (const {mesh} of parts) checkMesh(mesh);
    const count = triangleCount(parts);
    assert.ok(count > limit / 2 && count < limit, id + ' triangle count: ' + count);
  }
  for (const docked of [0, 7, 240]) {
    const model = vm.runInContext('Lean4HumanFrontier.vessel(240,' + docked + ')', context);
    const hull = geo.hullMeshes(model);
    assert.equal(hull.parts.length, Object.keys(model.parts).length);
    for (const {mesh} of hull.parts) checkMesh(mesh);
    const triangles = triangleCount(hull.parts);
    if (docked === 7) assert.ok(triangles > 4000 && triangles < 6000);
    assert.ok(triangles < 200000, 'hull triangle count: ' + triangles);
  }
});
