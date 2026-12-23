type TrustedHtmlPolicy = { createHTML(value: string): unknown };
type TrustedTypesLike = { createPolicy(name: string, rules: { createHTML(value: string): string }): TrustedHtmlPolicy };

const policyCache = new WeakMap<object, TrustedHtmlPolicy>();

export function setTrustedInnerHTML(target: Element | ShadowRoot, value: string): void {
  const tt = (window as Window & { trustedTypes?: TrustedTypesLike }).trustedTypes;
  if (!tt) { target.innerHTML = value; return; }
  let policy = policyCache.get(tt as object);
  if (!policy) {
    policy = tt.createPolicy("youmind-html", { createHTML: (html) => html });
    policyCache.set(tt as object, policy);
  }
  target.innerHTML = policy.createHTML(value) as string;
}
