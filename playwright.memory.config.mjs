import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'./tests/memory',workers:1,retries:0,timeout:240000,
  expect:{timeout:15000},reporter:'list',
  use:{...devices['Desktop Chrome'],baseURL:'http://127.0.0.1:4200',trace:'off',video:'off',screenshot:'off'},
  projects:[{name:'chromium-memory',use:{browserName:'chromium'}}],
  webServer:[
    {command:'node tests/e2e/mock-api.mjs',url:'http://127.0.0.1:4311/health',reuseExistingServer:false,timeout:20000},
    {command:'node tests/memory/serve-production.mjs',url:'http://127.0.0.1:4200',reuseExistingServer:false,timeout:20000}
  ]
});
