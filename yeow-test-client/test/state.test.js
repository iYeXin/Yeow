import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualClient, resolveProfile } from '../src/index.js';

function createClient(version) {
  return new VirtualClient(resolveProfile(version), {
    username: 'StateTest', host: '127.0.0.1', port: 25565, id: `state-${version}`,
  });
}

function inbound(client, name, data) {
  client._handleInbound({ state: 'play', name, data });
}

test('actionBar, bossBar and scoreboard states update from protocol packets', () => {
  const client = createClient('1.21.4');

  inbound(client, 'action_bar', { text: { type: 'string', value: 'hello' } });
  assert.equal(client.state.actionBar.text, 'hello');
  assert.equal(client.actionBar.history().length, 1);

  inbound(client, 'boss_bar', {
    entityUUID: 'bar-1', action: 0, title: 'Boss', health: 0.5, color: 1, dividers: 2, flags: 0,
  });
  assert.equal(client.bossBars.get('bar-1').title, 'Boss');
  assert.equal(client.bossBars.get('bar-1').health, 0.5);
  inbound(client, 'boss_bar', { entityUUID: 'bar-1', action: 2, health: 0.25 });
  assert.equal(client.bossBars.get('bar-1').health, 0.25);
  inbound(client, 'boss_bar', { entityUUID: 'bar-1', action: 1 });
  assert.equal(client.bossBars.get('bar-1'), null);

  inbound(client, 'scoreboard_objective', { name: 'obj', action: 0, displayText: 'Coins', type: 0 });
  assert.equal(client.state.scoreboard.objectives.obj.displayText, 'Coins');
  inbound(client, 'scoreboard_score', { itemName: 'Alice', scoreName: 'obj', value: 7 });
  assert.equal(client.state.scoreboard.scores.obj.Alice, 7);
  inbound(client, 'scoreboard_display_objective', { position: 1, name: 'obj' });
  assert.equal(client.state.scoreboard.displays[1], 'obj');
  inbound(client, 'teams', {
    team: 'red', mode: 0, name: 'Red', prefix: 'R ', suffix: '', friendlyFire: 0,
    nameTagVisibility: 'always', collisionRule: 'always', formatting: 0, players: ['Alice'],
  });
  assert.deepEqual(client.state.scoreboard.teams.red.players, ['Alice']);
  inbound(client, 'teams', { team: 'red', mode: 3, players: ['Bob'] });
  assert.deepEqual(client.state.scoreboard.teams.red.players, ['Alice', 'Bob']);
  inbound(client, 'reset_score', { entity_name: 'Alice', objective_name: 'obj' });
  assert.equal(client.state.scoreboard.scores.obj, undefined);
});

test('inventory windows keep current and per-window snapshots', () => {
  const client = createClient('1.21.4');
  const stone = { itemId: 1, itemCount: 3 };
  inbound(client, 'window_items', { windowId: 0, stateId: 2, items: [stone], carriedItem: null });
  assert.deepEqual(client.inventory.items(), [stone]);
  inbound(client, 'set_slot', { windowId: 0, stateId: 3, slot: 1, item: { itemId: 2, itemCount: 1 } });
  assert.deepEqual(client.inventory.slot(1), { itemId: 2, itemCount: 1 });
  assert.deepEqual(client.inventory.find((item) => item?.itemId === 2), { slot: 1, item: { itemId: 2, itemCount: 1 } });
  inbound(client, 'open_window', { windowId: 7, inventoryType: 'CHEST', windowTitle: 'Chest' });
  assert.equal(client.state.window.windowId, 7);
  assert.equal(client.state.window.title, 'Chest');
  inbound(client, 'window_items', { windowId: 7, stateId: 0, items: [null, stone], carriedItem: null });
  assert.deepEqual(client.inventory.items(7), [null, stone]);
  inbound(client, 'close_window', { windowId: 7 });
  assert.equal(client.state.window.windowId, 0);
  assert.deepEqual(client.inventory.items(7), []);
});

test('recipes, recipe book and advancements are normalized', () => {
  const client = createClient('1.21.4');
  inbound(client, 'declare_recipes', {
    recipes: [{ name: 'test:apple', items: [831] }],
    stoneCutterRecipes: [],
  });
  assert.equal(client.recipes.get('test:apple').name, 'test:apple');
  assert.deepEqual(client.recipes.get('test:apple').items, [831]);
  inbound(client, 'recipe_book_add', {
    entries: [{ recipe: { displayId: 42 }, flags: 0 }], replace: false,
  });
  assert.deepEqual(client.state.recipeBook, [42]);
  inbound(client, 'recipe_book_remove', { recipeIds: [42] });
  assert.deepEqual(client.state.recipeBook, []);

  inbound(client, 'advancements', {
    reset: true,
    advancementMapping: [{
      key: 'test:root',
      value: {
        parentId: null,
        displayData: {
          title: { type: 'string', value: 'Root' },
          description: { type: 'string', value: 'Start' },
          icon: { itemId: 1, itemCount: 1 },
          frameType: 0, flags: 0, xCord: 1, yCord: 2,
        },
        requirements: [['criteria']],
      },
    }],
    identifiers: ['test:root'],
    progressMapping: [{
      key: 'test:root',
      value: [{ criterionIdentifier: 'criteria', criterionProgress: 123 }],
    }],
  });
  assert.equal(client.advancements.get('test:root').title, 'Root');
  assert.equal(client.advancements.get('test:root').description, 'Start');
  assert.equal(client.advancements.progress('test:root').criteria, true);
  assert.deepEqual(client.state.advancementOrder, ['test:root']);
});

test('legacy 1.20.4 recipes and score reset shapes are handled', () => {
  const client = createClient('1.20.4');
  inbound(client, 'declare_recipes', {
    recipes: [{
      type: 'minecraft:crafting_shapeless',
      recipeId: 'test:legacy',
      data: { result: { itemId: 831, itemCount: 1 } },
    }],
  });
  assert.deepEqual(client.recipes.get('test:legacy').items, [831]);
  inbound(client, 'scoreboard_objective', { name: 'obj', action: 0, displayText: 'Coins', type: 0 });
  inbound(client, 'scoreboard_score', { itemName: 'Alice', action: 1, scoreName: 'obj', value: 7 });
  assert.equal(client.state.scoreboard.scores.obj.Alice, 7);
  inbound(client, 'scoreboard_score', { itemName: 'Alice', action: 0, scoreName: 'obj' });
  assert.equal(client.state.scoreboard.scores.obj, undefined);
});
