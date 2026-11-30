// K-4: deep links to Modulus, the owner of the clients (Norma § 5: Keystone shows, Modulus manages). Pure.

/** `<MODULUS_URL>/customers/<code>` — the customer's sheet in Modulus (route of Modulus src/app/(app)/customers/[code]). */
export const modulusCustomerHref = (baseUrl: string, code: string): string => `${baseUrl.replace(/\/+$/, '')}/customers/${encodeURIComponent(code)}`;

/** `<MODULUS_URL>/customers` — the customer register, where a new client is created. */
export const modulusCustomersHref = (baseUrl: string): string => `${baseUrl.replace(/\/+$/, '')}/customers`;
