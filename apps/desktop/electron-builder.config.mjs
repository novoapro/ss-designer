/** Signed when a certificate is given in CSC_LINK or CSC_NAME. Otherwise a Mac app is only signed "ad hoc", which Apple chips need to run it at all. */
const signed = !!(process.env.CSC_LINK || process.env.CSC_NAME)
export default {
  appId: 'com.github.novoapro.ss-designer',
  productName: 'SS Designer',
  directories: { output: 'release', buildResources: 'build' },
  // Everything is already bundled in dist/.
  files: ['dist/main.mjs', 'package.json', '!**/node_modules/**'],
  // As plain files and not in the archive: projects start the ssd command in it, and agents get copies of its skills and rules.
  extraResources: [{ from: 'dist/kit', to: 'kit' }],
  electronLanguages: ['en', 'en-US'],
  npmRebuild: false,
  publish: null,
  artifactName: 'SS-Designer-${version}-${os}-${arch}.${ext}',
  mac: { category: 'public.app-category.music', icon: 'build/icon-mac.png', target: [{ target: 'dmg', arch: ['arm64', 'x64'] }], ...(signed ? {} : { identity: '-', hardenedRuntime: false }) },
  win: { icon: 'build/icon.png', target: [{ target: 'nsis', arch: ['x64'] }] },
}
