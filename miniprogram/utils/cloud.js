/**
 * WorkBuddy 云服务客户端（单例）。
 * publicConfig 由工作台开通云服务后下发，endpoint / publishableKey 是允许下发到前端的公开配置；
 * 数据访问、登录态与请求头注入统一由 SDK 处理，业务代码只通过 cloud 调用。
 */
const { createMiniProgramWorkBuddyCloud } = require('@tencent-ai/workbuddy-cloud-sdk/miniprogram');
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics.js');

const publicConfig = {
  endpoint: 'https://mp-api.app.workbuddy.host',
  publishableKey: 'wbpk_0LoQd2EHKSSXbO7s2tq3SD_CRmqIdijjXaIM7ynFDIsSKhNdbWY7v9h',
};

const cloud = createMiniProgramWorkBuddyCloud({
  endpoint: publicConfig.endpoint,
  publishableKey: publicConfig.publishableKey,
  wx: createDiagnosticWx(wx),
});

module.exports = { cloud, publicConfig };
