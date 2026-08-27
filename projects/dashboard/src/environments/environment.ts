import { AppEnvironment } from './environment.type';

export const environment: AppEnvironment = {
  production: true,
  apiUrl: 'http://localhost:5000',
  socketUrl: 'http://localhost:5000',
  apiDomainTemplate: 'https://{tenant}.retm.sa',
  apiBasePath: '/api/dashboard',
  useMocks: false,
  // TODO(ops): production Reverb key/host come from SSM — fill per deploy.
  reverb: {
    key: 'd73cowhpxzah0osxdenl',
    host: '{tenant}.retm.sa',
    port: 443,
    scheme: 'https',
    path: '/ws',
  },
};
