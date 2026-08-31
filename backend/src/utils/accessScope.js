import createHttpError from "./httpError.js";

const scopedValue = (value) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const invalidScope = () =>
  createHttpError(403, "User access scope is not configured");

export const getAccessScope = (user) => {
  if (user?.role === "ADMIN") {
    return {
      unrestricted: true,
      division: null,
      department: null,
      zone: null,
    };
  }

  const division = scopedValue(user?.division);
  const zone = scopedValue(user?.zone);

  if (user?.role === "CONTROLLER") {
    if (!division || !zone) {
      throw invalidScope();
    }

    return {
      unrestricted: false,
      division,
      department: null,
      zone,
    };
  }

  if (user?.role === "DEPARTMENT_USER") {
    const department = scopedValue(user?.department);

    if (!department || !division || !zone) {
      throw invalidScope();
    }

    return {
      unrestricted: false,
      division,
      department,
      zone,
    };
  }

  throw invalidScope();
};

export const getStationDivisionWhere = (user) => {
  const scope = getAccessScope(user);
  return scope.unrestricted ? {} : { division: scope.division };
};

const sectionDivisionWhere = (division) => ({
  AND: [
    { fromStation: { is: { division } } },
    { toStation: { is: { division } } },
  ],
});

export const getRequestedSectionDivisionWhere = (requestedDivision) => {
  const division = scopedValue(requestedDivision);
  return division ? sectionDivisionWhere(division) : {};
};

export const getSectionDivisionWhere = (user) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return {};
  }

  return sectionDivisionWhere(scope.division);
};

export const getAssetAccessWhere = (user) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return {};
  }

  const filters = [
    {
      section: {
        is: sectionDivisionWhere(scope.division),
      },
    },
  ];

  if (scope.department) {
    filters.push({ department: scope.department });
  }

  return { AND: filters };
};

export const canAccessSection = (user, section) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return true;
  }

  return (
    section?.fromStation?.division === scope.division &&
    section?.toStation?.division === scope.division
  );
};

export const canAccessAsset = (user, asset) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return true;
  }

  const departmentAllowed =
    !scope.department || asset?.department === scope.department;

  return departmentAllowed && canAccessSection(user, asset?.section);
};

export const getMaintenanceTaskAccessWhere = (user) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return {};
  }

  const filters = [
    {
      section: {
        is: sectionDivisionWhere(scope.division),
      },
    },
  ];

  if (scope.department) {
    filters.push({ department: scope.department });
  }

  return { AND: filters };
};

export const canAccessMaintenanceTask = (user, task) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return true;
  }

  const departmentAllowed =
    !scope.department || task?.department === scope.department;

  return departmentAllowed && canAccessSection(user, task?.section);
};

export const getTrafficAccessWhere = (user) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return {};
  }

  return {
    section: {
      is: sectionDivisionWhere(scope.division),
    },
  };
};

export const canAccessTrafficRecord = (user, record) =>
  canAccessSection(user, record?.section);

export const getResourceAccessWhere = (user) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return {};
  }

  const filters = [
    {
      baseStation: {
        is: { division: scope.division },
      },
    },
  ];

  if (scope.department) {
    filters.push({
      OR: [{ department: scope.department }, { department: null }],
    });
  }

  return { AND: filters };
};

export const canAccessResourceBaseStation = (user, station) => {
  const scope = getAccessScope(user);
  return scope.unrestricted || station?.division === scope.division;
};

export const canAccessResource = (user, resource) => {
  const scope = getAccessScope(user);

  if (scope.unrestricted) {
    return true;
  }

  const departmentAllowed =
    !scope.department ||
    resource?.department === scope.department ||
    resource?.department === null;

  return (
    departmentAllowed && resource?.baseStation?.division === scope.division
  );
};
