import { AppEnvironment } from './environment.type';

export const environment: AppEnvironment = {
  production: false,
  apiUrl: 'http://localhost:5000',
  socketUrl: 'http://localhost:5000',
  apiDomainTemplate: 'https://{tenant}.retm.sa',
  apiBasePath: '/api/dashboard',
  useMocks: false,
  reverb: {
    key: 'd73cowhpxzah0osxdenl',
    host: '{tenant}.retm.sa',
    port: 443,
    scheme: 'https',
    path: '/ws',
  },
};
