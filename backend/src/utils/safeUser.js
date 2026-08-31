export const safeUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  department: true,
  division: true,
  zone: true,
};

export const authUserSelect = {
  ...safeUserSelect,
  isActive: true,
};

export const toSafeUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  department: user.department,
  division: user.division,
  zone: user.zone,
});
