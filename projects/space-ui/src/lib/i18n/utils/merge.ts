export function deepMerge(target: any, source: any) {
  const output = { ...target };
  if (!source) {
    return output;
  }
  Object.keys(source).forEach((key) => {
    if (source[key] instanceof Object && key in target) {
      output[key] = deepMerge(target[key], source[key]);
    } else {
      output[key] = source[key];
    }
  });
  return output;
}
