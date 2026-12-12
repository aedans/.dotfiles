# Avalon (llama.cpp fork for MoE models with the experts in RAM), llama-server only.
# Built with Avalon's own package.nix. Nix's cc-wrapper strips -march=native, and
# without __AVX2__ the CPU expert kernel is compiled out (~15x slower), so the ISA
# flags are explicit. Zen 4 has AVX-512 but no AVX-VNNI.
{ src, callPackage, cudaPackages }:
(callPackage "${src}/.devops/nix/package.nix" {
  inherit cudaPackages;
  useCuda = true;
  useWebUi = true;
}).overrideAttrs (old: {
  pname = "avalon";
  cmakeFlags = old.cmakeFlags ++ [
    "-DCMAKE_BUILD_TYPE=Release"
    "-DLLAMA_BUILD_TESTS=OFF"
    "-DLLAMA_BUILD_EXAMPLES=OFF"
    "-DGGML_AVX=ON"
    "-DGGML_AVX2=ON"
    "-DGGML_FMA=ON"
    "-DGGML_F16C=ON"
    "-DGGML_BMI2=ON"
    "-DGGML_AVX512=ON"
    "-DGGML_AVX512_VBMI=ON"
    "-DGGML_AVX512_VNNI=ON"
    "-DGGML_AVX512_BF16=ON"
  ];
  ninjaFlags = [ "llama-server" ];
  installPhase = ''
    runHook preInstall
    mkdir -p $out/bin $out/lib
    cp bin/llama-server $out/bin/
    find . -name '*.so*' -exec cp -P {} $out/lib/ \;
    runHook postInstall
  '';
  postInstall = "";
  # The libraries sit next to each other in $out/lib, found through the runpath
  postFixup = (old.postFixup or "") + ''
    patchelf --add-rpath $out/lib $out/bin/llama-server
  '';
})
