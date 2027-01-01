// Vite gives a file whose import ends in ?url&inline as a data URL.
declare module '*.bank?url&inline' {
  const url: string
  export default url
}
