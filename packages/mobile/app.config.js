const { statSync } = require("node:fs");
const { join } = require("node:path");

const googleServicesFile = "./google-services.json";

module.exports = ({ config }) => {
  if (!statSync(join(__dirname, googleServicesFile), { throwIfNoEntry: false })?.isFile()) {
    return config;
  }

  return {
    ...config,
    android: { ...config.android, googleServicesFile },
  };
};
