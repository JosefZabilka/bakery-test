// Czech URLs of the public site (one place, so links and routes agree).
export const productPath = (slug: string) => `/nabidka/${encodeURIComponent(slug)}`;
export const categoryPath = (slug: string) => `/co-peceme/${encodeURIComponent(slug)}`;
export const searchPath = (q = '') => (q ? `/hledat?q=${encodeURIComponent(q)}` : '/hledat');
export const MAPS_URL = 'https://maps.google.com/?q=Lipov%C3%A1+12,+Brno-%C5%BDabov%C5%99esky';
