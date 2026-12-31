const { getDefaultConfig } = require('expo/metro-config')
const path = require('node:path')

const config = getDefaultConfig(__dirname)
const root = path.resolve(__dirname, '..')
// The shared parts live next to this app, but only this app's packages are used.
config.watchFolders = ['shared', 'skills', 'contracts', 'trading'].map((folder) => path.join(root, folder))
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')]
config.resolver.disableHierarchicalLookup = false
config.resolver.extraNodeModules = { fflate: path.join(__dirname, 'node_modules/fflate') }
module.exports = config
