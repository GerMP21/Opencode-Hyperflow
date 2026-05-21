function canAccess(user) {
  return user?.role === "admin";
}

module.exports = { canAccess };
