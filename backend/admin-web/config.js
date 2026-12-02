// Runtime config:
// - localhost: use the local backend (memory or local MySQL) and dev login
// - deployed static hosting: use the CloudBase gateway and CloudBase login
const isLocalHost =
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1" ||
  location.hostname === "::1";

const LOCAL_CONFIG = {
  apiBase: "",
  devLogin: true,
  envId: "et-dev-d9g7yxk8kc3490b67",
  region: "ap-shanghai",
  publishableKey: "",
};

const CLOUD_CONFIG = {
  apiBase:
    "https://et-dev-d9g7yxk8kc3490b67-1256582811.ap-shanghai.app.tcloudbase.com/game-api",
  devLogin: false,
  envId: "et-dev-d9g7yxk8kc3490b67",
  region: "ap-shanghai",
  // Publishable key is public by design. Never put a secret key here.
  publishableKey:
    "eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJpc3MiOiJodHRwczovL2V0LWRldi1kOWc3eXhrOGtjMzQ5MGI2Ny5hcC1zaGFuZ2hhaS50Y2ItYXBpLnRlbmNlbnRjbG91ZGFwaS5jb20iLCJzdWIiOiJhbm9uIiwiYXVkIjoiZXQtZGV2LWQ5Zzd5eGs4a2MzNDkwYjY3IiwiZXhwIjo0MDk5ODc5NjIxLCJpYXQiOjE3OTYxOTY0MjEsIm5vbmNlIjoiTXF3cVdmUk1ROVNCMnUwaWtyWHlCUSIsImF0X2hhc2giOiJNcXdxV2ZSTVE5U0IydTBpa3JYeUJRIiwibmFtZSI6IkFub255bW91cyIsInNjb3BlIjoiYW5vbnltb3VzIiwicHJvamVjdF9pZCI6ImV0LWRldi1kOWc3eXhrOGtjMzQ5MGI2NyIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJ1c2VyX3R5cGUiOiIiLCJjbGllbnRfdHlwZSI6ImNsaWVudF91c2VyIiwiaXNfc3lzdGVtX2FkbWluIjpmYWxzZX0.ewUoJDPdqDbtOPZwKHytcJd7xrravhihmFmlGvcrwls36w3Ug_8dfonCOVE4nKJNBh5FhTaxPQ9hOhmkyvWHibdCCREUcvalZ-TdLcgYM4tZQFTg2JxahYKyZI3o_NsKEOsws2pOb93FO50kJQ4ifc1gqVQ8yGu3p31Hi63GZhzgAtj--o2uS14CfSx10EiJVCUKERfcoOgG_6RuxIG_szLzhpEQ3xEYH6qfCHPaR30Z3bRccnl8OMhpm6yOfV221oL5TAB8C75dJpCyY5gA3FsOTfLSdwky5PXY1mGPTS0DN1gYh_Mw3mZBGVAyTdK9g1eEzX8Hndm9m3mfS_vdIw",
};

window.ADMIN_CONFIG = isLocalHost ? LOCAL_CONFIG : CLOUD_CONFIG;
