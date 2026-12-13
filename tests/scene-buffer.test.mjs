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
