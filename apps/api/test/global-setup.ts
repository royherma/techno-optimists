export default function globalSetup() {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 22) {
    throw new Error(
      `techno-optimists tests require Node 22 (uses node:sqlite). ` +
      `Current: Node ${process.versions.node}. Run \`nvm use\` (see .nvmrc).`
    )
  }
}
