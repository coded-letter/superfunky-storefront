import { graphqlRequest, type GraphqlResponse } from "@funky/sdk";

type BiographyRequester = <T>(query: string, variables?: Record<string, unknown>, token?: string) => Promise<GraphqlResponse<T>>;

export async function getLocalizedAuthorBios(
  userIds: readonly number[],
  languageCode: string,
  token?: string,
  request: BiographyRequester = graphqlRequest,
): Promise<Map<number, string>> {
  const ids = [...new Set(userIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
  const bios = new Map<number, string>();
  for (let offset = 0; offset < ids.length; offset += 40) {
    const batch = ids.slice(offset, offset + 40);
    const fields = batch.map((id) => `
      user${id}: user(id: "${id}", idType: DATABASE_ID) {
        storefrontDescription(language: $language)
      }`).join("\n");
    const { data, errors } = await request<Record<string, { storefrontDescription: string | null } | null>>(
      `query StorefrontLocalizedAuthorBios($language: String!) { ${fields} }`,
      { language: languageCode.toLowerCase() },
      token,
    );
    if (errors?.length) {
      if (errors.every(({ message }) =>
        message.includes('Cannot query field "storefrontDescription"')
        || message.includes('Cannot query field "user" on type "RootQuery"')
      )) {
        return bios;
      }
      throw new Error(errors.map(({ message }) => message).join("; "));
    }
    if (!data) throw new Error("The localized author biography query returned no data");
    for (const id of batch) {
      const bio = data[`user${id}`]?.storefrontDescription?.trim();
      if (bio) bios.set(id, bio);
    }
  }
  return bios;
}
