export type MerchantPolicy = { returns: Record<string, unknown> | null; shipping: Record<string, unknown>[] };
export function parseMerchantPolicy(input: unknown): MerchantPolicy | null;
export function merchantOrganization(policy: MerchantPolicy | null | undefined, name: string | undefined, origin: string | undefined): Record<string, unknown> | undefined;
