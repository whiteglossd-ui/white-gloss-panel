const { loadCompany } = require('./company.cjs');

module.exports = ({config}) => {
  const p = loadCompany();
  return {
    ...config, name:p.name, slug:p.slug, icon:p.icon,
    ios:{...config.ios, bundleIdentifier:p.iosId, infoPlist:{
      ...config.ios.infoPlist, NSCameraUsageDescription:p.cameraText,
      NSPhotoLibraryUsageDescription:p.photoText, NSMicrophoneUsageDescription:p.microphoneText
    }},
    android:{...config.android, package:p.androidId},
    extra:{...config.extra, ...(p.easProjectId ? {eas:{projectId:p.easProjectId}} : {}), company:{
      panelUrl:p.panelUrl, calculator:p.calculator, accent:p.accent, background:p.background, text:p.text,
      anbindungen:p.anbindungen
    }}
  };
};
