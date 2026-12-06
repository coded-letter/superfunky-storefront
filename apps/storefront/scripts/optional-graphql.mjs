export function hasOnlyMissingRootField(errors, fieldName) {
  if (!errors?.length) return false;
  const normalizedField = fieldName.toLowerCase();
  return errors.every(({ message }) => {
    const normalizedMessage = message.toLowerCase();
    return (
      normalizedMessage.includes(`cannot query field "${normalizedField}" on type "rootquery"`)
      || normalizedMessage.includes(`field "${normalizedField}" is not defined by type "rootquery"`)
    );
  });
}

export function hasOnlyMissingField(errors, fieldName, typeName) {
  if (!errors?.length) return false;
  const normalizedField = fieldName.toLowerCase();
  const normalizedType = typeName.toLowerCase();
  return errors.every(({ message }) => {
    const normalizedMessage = message.toLowerCase();
    return (
      normalizedMessage.includes(`cannot query field "${normalizedField}" on type "${normalizedType}"`)
      || normalizedMessage.includes(`field "${normalizedField}" is not defined by type "${normalizedType}"`)
    );
  });
}

export function hasOnlyUnknownTypes(errors, typeNames) {
  if (!errors?.length) return false;
  const normalizedTypeNames = new Set(typeNames.map((typeName) => typeName.toLowerCase()));
  return errors.every(({ message }) => {
    const match = message.match(/unknown type "([^"]+)"/i);
    return match && normalizedTypeNames.has(match[1].toLowerCase());
  });
}

export function hasOnlyOptionalRouteSchemaErrors(errors, commerceTypeNames) {
  if (!errors?.length) return false;
  const normalizedTypeNames = new Set(commerceTypeNames.map((typeName) => typeName.toLowerCase()));
  return errors.every(({ message }) => {
    const unknownType = message.match(/unknown type "([^"]+)"/i);
    if (unknownType) return normalizedTypeNames.has(unknownType[1].toLowerCase());
    return /cannot query field "language" on type "communitypost"/i.test(message);
  });
}
