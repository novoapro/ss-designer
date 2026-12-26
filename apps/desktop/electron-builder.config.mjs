/** Signed when a certificate is given in CSC_LINK or CSC_NAME. Otherwise a Mac app is only signed "ad hoc", which Apple chips need to run it at all. */
const signed = !!(process.env.CSC_LINK || process.env.CSC_NAME)
/** A release gets its version from its tag, such as v1.2.0. Otherwise the one in package.json counts. */
const tag = process.env.SSD_VERSION, version = tag?.replace(/^v/, '')
if (tag && !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) throw new Error(`"${tag}" is not a version. Name the tag like v1.2.0, or v1.2.0-beta.1 for a trial.`)
export default {
  ...(tag ? { extraMetadata: { version } } : {}),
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
