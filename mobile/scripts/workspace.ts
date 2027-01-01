// Both native hosts read a local stylesheet. No script is fetched from a CDN.
const base = new URL('../', import.meta.url);
const read = (file: string): Promise<string> => Bun.file(new URL('workspace/' + file, base)).text();
const shared = await read('shared.css');
for (const [platform, output] of [
  ['ios', 'ios/NitroUI/app.css'],
  ['android', 'android/app/src/main/assets/app.css'],
] as const) {
  await Bun.write(new URL(output, base), shared + '\n' + await read(platform + '.css'));
}
