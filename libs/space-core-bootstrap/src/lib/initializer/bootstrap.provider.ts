import { provideLanguage } from "@space-core-translate";
import { provideTheme } from "../theme";
import { provideAnimation } from "../animation";
import { makeEnvironmentProviders } from "@angular/core";
import { provideViewport } from "../viewport";

export function provideSpaceBootstrap() {
  return makeEnvironmentProviders([
    provideTheme(),
    provideLanguage(),
    provideAnimation(),
    provideViewport(),
    // provideLayout(),
  ]);
}
