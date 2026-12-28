'use strict';
// For someone who forgot their password: npm run reset-password -- <username>
const crypto = require('node:crypto');
const path = require('node:path');
const { openAccounts } = require('../lib/accounts');

const username = process.argv[2];
if (!username) {
  console.error('Usage: npm run reset-password -- <username>');
  process.exit(1);
}
const password = crypto.randomBytes(9).toString('base64url');
openAccounts(path.join(__dirname, '..', 'data', 'accounts.db'))
  .setPassword(username, password)
  .then(() => console.log(`New password for ${username}: ${password}\nThey can change it under Settings.`))
  .catch((err) => { console.error(err.message); process.exit(1); });
