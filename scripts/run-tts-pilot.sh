#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."

pilot="$PWD/local-data/tts-pilot"
trainer="$pilot/upstream/finetune-hf-vits"
python="$pilot/train-venv/bin/python"
base="$PWD/models/mms-tts-bcl"
run=${TARAM_TTS_RUN_DIR:-"$pilot/run-01"}
steps=${1:-120}
name=${2:-candidate}

if [ ! -x "$python" ] || [ ! -f "$trainer/run_vits_finetuning.py" ] || [ ! -d "$run/audiofolder/validation" ]; then
  echo 'Install the pilot training tools and prepare the screened audio folder first.' >&2
  exit 1
fi
export HF_HUB_OFFLINE=1 HF_DATASETS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 OMP_NUM_THREADS=2
if [ ! -f "$pilot/mms-bcl-training/model.safetensors" ]; then
  printf '%s  %s\n' '54774dd27622aec963cdc3ef72833a55fdcf3ad162d36d46359bc448fab404b8' \
    "$pilot/upstream/D_100000.pth" | sha256sum -c -
  "$python" "$trainer/convert_original_discriminator_checkpoint.py" \
    --generator_checkpoint_path "$base" --checkpoint_path "$pilot/upstream/D_100000.pth" \
    --pytorch_dump_folder_path "$pilot/mms-bcl-training"
fi
if ! compgen -G "$trainer/monotonic_align/monotonic_align/core*.so" >/dev/null; then
  (cd "$trainer/monotonic_align" && mkdir -p monotonic_align && "$python" setup.py build_ext --inplace)
fi

exec "$python" "$trainer/run_vits_finetuning.py" \
  --model_name_or_path "$pilot/mms-bcl-training" --dataset_name "$run/audiofolder" \
  --audio_column_name audio --text_column_name text --train_split_name train --eval_split_name validation \
  --output_dir "$run/$name" --max_steps "$steps" --seed 42 \
  --do_train --do_eval --fp16 --per_device_train_batch_size 1 --per_device_eval_batch_size 1 \
  --min_duration_in_seconds 0.4 --max_duration_in_seconds 9 \
  --learning_rate 2e-5 --adam_beta1 0.8 --adam_beta2 0.99 --warmup_steps 5 \
  --weight_disc 3 --weight_fmaps 1 --weight_gen 1 --weight_kl 1.5 --weight_duration 1 --weight_mel 35 \
  --logging_steps 10 --eval_steps 40 --save_steps 60 --save_total_limit 1 --report_to none
