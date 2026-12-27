'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

test('saving a profile keeps it open, and a failed save changes nothing', async () => {
  const source = readFileSync('public/app.js', 'utf8');
  const handler = source.slice(source.indexOf("el('save-cv-btn').addEventListener"), source.indexOf("el('delete-cv-btn').addEventListener"));
  for (const id of [null, 'ada']) {
    for (const ok of [true, false]) {
      let save;
      const alerts = [];
      const json = '{"name":"Ada"}';
      const elements = {
        'save-cv-btn': { addEventListener: (_, callback) => { save = callback; } },
        'cv-json': { value: json }, 'cv-error': {}, 'cv-editor-title': { textContent: 'Ada' },
      };
      const state = { selectedPersonId: id };
      const context = vm.createContext({
        showToast: (message) => alerts.push(message),
        el: key => elements[key], state, withLoading: (_, action) => action,
        fetchJson: async (url, options) => {
          assert.equal(url, id ? '/api/cv/ada' : '/api/people');
          assert.equal(options.method, id ? 'PUT' : 'POST');
          if (!ok) throw new Error('Save failed');
          return { id: 'ada', name: 'Ada' };
        },
        profileChanged() {}, loadPeople: async () => {},
      });
      vm.runInContext(handler, context);
      assert.equal(elements['cv-json'].value, json);
      if (ok) {
        await save();
        assert.deepEqual(alerts, ['Profile saved']);
        assert.equal(state.savedProfile, json);
        assert.equal(state.selectedPersonId, 'ada');
        assert.equal(elements['cv-editor-title'].textContent, 'Ada');
      } else {
        await assert.rejects(save(), /Save failed/);
        assert.deepEqual(alerts, []);
        assert.equal(state.savedProfile, undefined);
        assert.equal(state.selectedPersonId, id);
      }
    }
  }
});
