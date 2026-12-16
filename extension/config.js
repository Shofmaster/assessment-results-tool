export const APPS = {
  online: 'https://www.aerogaptechnologies.com',
  local: 'http://localhost:5173',
};

export async function appOrigin() {
  const { app } = await chrome.storage.local.get('app');
  return APPS[app] ?? APPS.online;
}
