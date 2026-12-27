'use strict';

// Runs last, once every other script is in place.
showTab(tabInAddress());
showSkill({});

const ready = withLoading('Opening your workspace…', async () => {
  state.account = await fetchJson('/api/account');
  el('account-name').textContent = state.account.username;
  state.defaults = await fetchJson('/api/defaults');
  setJobsView(readLocal('jobsView'));
  await Promise.all([loadPeople(), loadSkills()]);
  await restoreDrafts();
  renderDefaults();
  await openAddress();
})();
