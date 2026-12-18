App({
  onLaunch() {
    if (wx.cloud) {
      wx.cloud.init({
        env: 'cloud1-d8gvn29cp5db2d8e0',
        traceUser: true
      });
    } else {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
    }
  },
  globalData: {
    appName: '食光与你',
    envId: 'cloud1-d8gvn29cp5db2d8e0'
  }
});
