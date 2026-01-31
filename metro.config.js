const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Force socket.io-client to use browser build instead of ESM
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "socket.io-client") {
    return context.resolveRequest(
      context,
      "socket.io-client/dist/socket.io.js",
      platform
    );
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
