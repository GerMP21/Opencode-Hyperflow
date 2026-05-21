const assert = require("node:assert/strict");
const { canAccess } = require("../src/auth.js");

assert.equal(canAccess({ role: "admin" }), true);
assert.equal(canAccess({ role: "guest" }), false);
