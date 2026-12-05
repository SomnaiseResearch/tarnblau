export const demoAvailable = process.env.PRIVACY_DEPLOYMENT !== 'production' ||
  process.env.PRIVACY_PUBLIC_DEMO_ENABLED === '1';
