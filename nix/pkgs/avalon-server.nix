# Launcher for Avalon's llama-server with the tuned settings (see ~/models/tune/NOTES.md).
# Foreground; extra arguments go to llama-server. Environment overrides:
#   MODELS (~/models), MODEL (Qwen4-Avalon, a directory under MODELS), MTP=0 (no draft),
#   MTP_MODEL (default: the one .gguf under $MODEL/MTP), CACHE_RAM (MiB, default 0),
#   CKPT_STEP (--checkpoint-min-step), THINK_BUDGET (--reasoning-budget, default none),
#   HOST (0.0.0.0), PORT (8080).
{ writeShellApplication, avalon, systemd }:
writeShellApplication {
  name = "avalon-server";
  runtimeInputs = [ systemd ];
  # SC2054: the comma in --spec-type ngram-simple,draft-mtp is meant
  excludeShellChecks = [ "SC2054" ];
  text = ''
    cd "''${MODELS:-$HOME/models}/''${MODEL:-Qwen4-Avalon}"

    main=$(find . -maxdepth 1 -name '*-00001-of-*.gguf' | head -n1)
    [ -n "$main" ] || main=$(find . -maxdepth 1 -name '*.gguf' ! -name 'mmproj*' | head -n1)
    [ -n "$main" ] || { echo "no model .gguf in $PWD" >&2; exit 1; }

    args=(
      -m "$main"
      -c 262144 -b 32768 -ub 16384 -fa on -ctk q8_0 -ctv q4_0 --jinja --parallel 1
      --min-p 0
      --cache-ram "''${CACHE_RAM:-0}"
      --host "''${HOST:-0.0.0.0}" --port "''${PORT:-8080}"
    )

    # MTP draft head; Qwen4's drafts 2 tokens best (Avalon's installer)
    if [ "''${MTP:-1}" != 0 ]; then
      mtp=''${MTP_MODEL:-$(find MTP -maxdepth 1 -name '*.gguf' 2>/dev/null | head -n1)}
      if [ -n "$mtp" ]; then
        args+=(-md "$mtp" -ctkd q8_0 -ctvd q8_0)
        case "$main" in
          *Qwen4*) args+=(--spec-type draft-mtp --spec-draft-n-max 2 -ubd 1024) ;;
          *) args+=(--spec-type ngram-simple,draft-mtp -ubd 256) ;;
        esac
      fi
    fi

    # Vision projector on the CPU, so its VRAM stays with the expert cache.
    # Without one, an image from Claude Code crashes the request.
    [ -f mmproj-F16.gguf ] && args+=(--mmproj mmproj-F16.gguf --no-mmproj-offload)

    [ -n "''${CKPT_STEP:-}" ] && args+=(--checkpoint-min-step "$CKPT_STEP")
    [ -n "''${THINK_BUDGET:-}" ] && args+=(--reasoning-budget "$THINK_BUDGET")

    # Qwen4's experts of 256 KiB and more go in the cache (Avalon's measured setting)
    case "$main" in
      *Qwen4*) export GGML_CUDA_MOE_CACHE_MIN_EXPERT_KB=''${GGML_CUDA_MOE_CACHE_MIN_EXPERT_KB:-256} ;;
    esac

    # A scope that never swaps: the kernel takes the page cache instead of the experts.
    # A systemd service (INVOCATION_ID) sets MemorySwapMax itself.
    run=()
    [ -z "''${INVOCATION_ID:-}" ] && systemd-run --user --scope -q -p MemorySwapMax=0 true 2>/dev/null \
      && run=(systemd-run --user --scope -q -p MemorySwapMax=0)

    exec "''${run[@]}" ${avalon}/bin/llama-server "''${args[@]}" "$@"
  '';
}
