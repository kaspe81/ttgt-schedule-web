import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./browser-tests',timeout:90000,workers:2,reporter:'line',
 webServer:{command:'python3 -m http.server 8080 --bind 127.0.0.1 --directory dist',url:'http://127.0.0.1:8080',timeout:20000,reuseExistingServer:false},
 projects:[{name:'chromium',use:{browserName:'chromium'}},{name:'webkit',use:{browserName:'webkit'}}]
});
