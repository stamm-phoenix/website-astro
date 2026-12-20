{
  description = "The new website for DPSG Stamm Phoenix written in Astro";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    # Azure CLI's Fabric dependency is currently broken on unstable (Invoke 3).
    nixpkgs-azure-cli.url = "github:NixOS/nixpkgs/nixos-26.05";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = {
    self,
    nixpkgs,
    flake-utils,
    nixpkgs-azure-cli,
    ...
  }:
    flake-utils.lib.eachDefaultSystem (system: let
      pkgs = import nixpkgs {
        inherit system;
        config = {
          allowUnfree = true;
          # The Android SDK of the shell `android` (docs/android-app.md).
          android_sdk.accept_license = true;
        };
      };

      azureCli = nixpkgs-azure-cli.legacyPackages.${system}.azure-cli;
      bun = pkgs.bun;
      node = pkgs.nodejs_22;
      # nixpkgs still ships 3.0.0-beta.33, whose documentation tool fails on
      # every call. Remove this override once nixpkgs reaches this version.
      azureMcpVersion = "3.0.0-beta.50";
      azureMcpSources = {
        x86_64-linux = {
          asset = "linux-x64-native";
          hash = "sha256-nv8AaVMl3P+y0yPBdcXmJZi4/0NWNHXhKfVjJbNr9gs=";
        };
        aarch64-linux = {
          asset = "linux-arm64";
          hash = "sha256-U27Ab8s5X9f3IBymUx7IZ5q7qHO441ikhaBx+HBYdxc=";
        };
        x86_64-darwin = {
          asset = "osx-x64";
          hash = "sha256-FEKt+erKuCn0l6WDZT+ZKYQLOvWAGfU3XXzE+OmR5eE=";
        };
        aarch64-darwin = {
          asset = "osx-arm64";
          hash = "sha256-R6vT2zC3Oc0qNOtIuUgCVXQB1Bpzxg8ZjJOq3MGYeLo=";
        };
      };
      azureMcpSource = azureMcpSources.${system} or (throw "azure-mcp is not available for ${system}");
      azureMcp = pkgs.azure-mcp.overrideAttrs (previous: {
        version = azureMcpVersion;
        src = pkgs.fetchzip {
          url = "https://github.com/microsoft/mcp/releases/download/Azure.Mcp.Server-${azureMcpVersion}/Azure.Mcp.Server-${azureMcpSource.asset}.zip";
          inherit (azureMcpSource) hash;
          stripRoot = false;
        };
        buildInputs =
          (previous.buildInputs or [])
          ++ [pkgs.icu pkgs.openssl pkgs.zlib]
          ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
            pkgs.alsa-lib
            pkgs.gst_all_1.gstreamer
            pkgs.libX11
            pkgs.webkitgtk_4_1
            pkgs.gtk3
            pkgs.pango
            pkgs.harfbuzz
            pkgs.at-spi2-core
            pkgs.cairo
            pkgs.gdk-pixbuf
            pkgs.libsoup_3
            pkgs.glib
            pkgs.libsecret
            pkgs.p11-kit
            pkgs.util-linux
          ];
        installPhase = ''
          runHook preInstall

          # Keep the executable name and adjacent .NET runtime files intact.
          # A hidden executable name breaks System.CommandLine command discovery.
          mkdir -p "$out/libexec/azure-mcp"
          cp -r . "$out/libexec/azure-mcp/"
          chmod +x "$out/libexec/azure-mcp/azmcp"

          makeWrapper "$out/libexec/azure-mcp/azmcp" "$out/bin/azure-mcp" \
            --prefix PATH : ${pkgs.lib.makeBinPath [azureCli]} \
            --prefix ${
            if pkgs.stdenv.hostPlatform.isDarwin
            then "DYLD_LIBRARY_PATH"
            else "LD_LIBRARY_PATH"
          } : ${pkgs.lib.makeLibraryPath [pkgs.icu pkgs.openssl pkgs.zlib]}

          runHook postInstall
        '';
      });
    in {
      packages.azure-mcp = azureMcp;

      apps.azure-mcp = {
        type = "app";
        program = pkgs.lib.getExe azureMcp;
        meta.description = azureMcp.meta.description;
      };

      packages.astro = pkgs.stdenv.mkDerivation {
        pname = "astro-built";
        version = "0.1.0";
        src = ./web;

        nativeBuildInputs = [bun];

        buildPhase = ''
          set -euo pipefail

          export HOME=$(mktemp -d)
          bun install --frozen-lockfile
          bun run build

          if [ ! -d dist ]; then
            echo "ERROR: build didn't produce a 'dist/' directory"
            exit 1
          fi

          mkdir -p $out
          cp -r dist/* $out/
        '';

        installPhase = "true";

        meta = with pkgs.lib; {
          description = "The new website for DPSG Stamm Phoenix written in Astro";
          maintainers = with maintainers; [
            hugo-berendi
            welles
          ];
          license = licenses.mit;
        };
      };

      packages.pack =
        pkgs.runCommand "astro-dist-tarball" {
          buildInputs = [bun];
          src = ./web;
        } ''
          set -euo pipefail

          cp -r $src/* .
          chmod -R u+w .

          export HOME=$(mktemp -d)
          bun install --frozen-lockfile
          bun run build

          if [ ! -d dist ]; then
            echo "ERROR: build didn't produce a 'dist/' directory"
            exit 1
          fi

          mkdir -p $out
          tar -C dist -czf $out/astro-dist.tar.gz .
        '';

      # Android app in android/: JDK and SDK; Gradle comes from the wrapper (./gradlew).
      devShells.android = let
        androidSdk =
          (pkgs.androidenv.composeAndroidPackages {
            platformVersions = ["37.0"];
            buildToolsVersions = ["36.0.0"];
            includeEmulator = false;
            includeNDK = false;
            includeSources = false;
            includeSystemImages = false;
          }).androidsdk;
      in
        pkgs.mkShell {
          buildInputs = [pkgs.jdk21 androidSdk];
          ANDROID_HOME = "${androidSdk}/libexec/android-sdk";
          shellHook = ''
            echo "📱 shell: Android SDK, $(java -version 2>&1 | head -1)"
            echo "Run in android/: ./gradlew assembleDebug — ./gradlew lint bundleRelease"
          '';
        };

      devShells.default = pkgs.mkShell {
        buildInputs = [
          bun
          node
          azureCli
          azureMcp
          pkgs.git
          pkgs.direnv
          pkgs.ripgrep
          pkgs.just
          pkgs.steam-run
          pkgs.act
        ];

        shellHook = ''
          alias swa='steam-run swa'
          echo "📦 shell: bun $(bun --version)"
          echo "Run: bun install  — bun run build  — bun run dev"
        '';
      };
    });
}
