/**
 * CSS Modules ambient type. The client bundler compiles `*.module.css` with
 * lightningcss and returns the hashed class map as the default export.
 */
declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>
  export default classes
}
