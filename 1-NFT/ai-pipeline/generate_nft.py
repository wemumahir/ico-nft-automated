"""
SentientNodes AI pipeline
=========================
traits  ->  prompt  ->  AI image (Stable Diffusion Turbo, runs locally)  ->  IPFS CID
        ->  ERC-721 metadata JSON (with AI provenance)  ->  IPFS CID  ->  ipfs://<CID> for mint()

Example:
    python generate_nft.py --job-id demo-001 --name "The Lattice of First Light" \
        --node-class Oracle --core-color "Neon Cyan" --level 1 \
        --achievement "Blockchain Pioneer" --seed 421337

Outputs go to ./output/images and ./output/metadata. Upload both files to IPFS
(e.g. Pinata, CID version 1): the CIDs printed here are the CIDs IPFS will assign.
"""

import argparse
import base64
import datetime
import hashlib
import json
import os
import pathlib
import sys
import time

# Runtime settings for Windows/Anaconda (must be set before torch/transformers are imported).
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")  # Anaconda ships two OpenMP runtimes
os.environ.setdefault("USE_TF", "0")                   # transformers: never import TensorFlow
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")

MODEL_ID = "stabilityai/sd-turbo"
OUT = pathlib.Path(__file__).parent / "output"

# Prompt template from the project brief; {slots} are filled from the NFT traits so
# that the artwork always matches the on-chain attributes.
# Kept under CLIP's 77-token limit (longer prompts are silently truncated by the model).
BASE_PROMPT = (
    "futuristic 3D isometric collector's badge of decentralized artificial intelligence, "
    "{motif}, glowing neural network nodes linked by golden blockchain cubes, {evolution}, "
    "dark obsidian background, {color} and purple rim lighting, Octane render, 8k, "
    "Unreal Engine 5 style, centered NFT avatar"
)
CLASS_MOTIFS = {
    "Oracle": "a radiant all-seeing eye at its core",
    "Sentinel": "a crystalline shield lattice",
    "Scholar": "holographic books orbiting the core",
    "Architect": "precise geometric scaffolding",
}
EVOLUTION = {
    1: "a sparse network of a few nodes",
    2: "a dense branching network with brighter energy",
    3: "a vast radiant constellation of nodes with a halo",
}
RARITY = {1: "Rare", 2: "Epic", 3: "Legendary"}


def build_prompt(node_class: str, color: str, level: int) -> str:
    return BASE_PROMPT.format(motif=CLASS_MOTIFS[node_class], evolution=EVOLUTION[level], color=color.lower())


def load_pipeline():
    """Load SD-Turbo once. The HTTP worker keeps this object in memory."""
    import torch
    import transformers
    from diffusers import AutoPipelineForText2Image
    from diffusers.utils import logging as diffusers_logging

    diffusers_logging.set_verbosity_error()
    transformers.logging.set_verbosity_error()

    torch.set_num_threads(os.cpu_count() or 4)
    pipe = AutoPipelineForText2Image.from_pretrained(MODEL_ID, variant="fp16", torch_dtype=torch.float32)
    pipe.set_progress_bar_config(disable=True)
    return pipe


def generate_image(prompt: str, seed: int, steps: int, size: int, pipeline=None):
    """Text-to-image with SD-Turbo. Same model + prompt + seed + steps => same image (on CPU)."""
    import torch

    pipe = pipeline or load_pipeline()
    generator = torch.Generator("cpu").manual_seed(seed)
    # SD-Turbo is distilled for 1-4 steps and is used without classifier-free guidance.
    result = pipe(prompt=prompt, num_inference_steps=steps, guidance_scale=0.0,
                  height=size, width=size, generator=generator)
    return result.images[0]


def ipfs_cid_v1(data: bytes) -> str:
    """CID that `ipfs add --cid-version 1` (and Pinata) assign to a file of at most 256 KiB:
    a single raw block -> CIDv1 = <version 1><codec raw 0x55><multihash sha2-256>, base32."""
    if len(data) > 262_144:
        raise ValueError("file > 256 KiB would be chunked into a UnixFS DAG; keep images smaller")
    cid_bytes = bytes([0x01, 0x55, 0x12, 0x20]) + hashlib.sha256(data).digest()
    return "b" + base64.b32encode(cid_bytes).decode().lower().rstrip("=")


def options() -> dict:
    """Pipeline vocabulary for the web platform (prints instantly: no model is loaded)."""
    return {"model": MODEL_ID, "base_prompt": BASE_PROMPT, "classes": CLASS_MOTIFS,
            "evolution": EVOLUTION, "rarity": RARITY}


def generate_artwork(job_id: str, name: str, node_class: str, core_color: str,
                     level: int, achievement: str, seed: int, out_dir: pathlib.Path = OUT,
                     faculty: str = "Artificial Intelligence", steps: int = 4,
                     size: int = 384, pipeline=None, log=print) -> dict:
    """Generate files and return their manifest entry.

    This function contains no process-global state, so it works both from the
    command line and from the persistent local API worker. Passing a preloaded
    `pipeline` avoids reloading the model after the first worker request.
    """
    out = pathlib.Path(out_dir)
    (out / "images").mkdir(parents=True, exist_ok=True)
    (out / "metadata").mkdir(parents=True, exist_ok=True)
    stem = f"job-{job_id}-level-{level}"

    prompt = build_prompt(node_class, core_color, level)
    log(f"[1/4] Generating image with {MODEL_ID} (seed {seed}, {steps} steps)...")
    t0 = time.time()
    image = generate_image(prompt, seed, steps, size, pipeline=pipeline)
    log(f"      done in {time.time() - t0:.1f} s")
    image_path = out / "images" / f"{stem}.jpg"
    # Keep files within the local raw-CID gateway's one-block limit.
    quality = 92
    image.save(image_path, quality=quality, optimize=True)
    while image_path.stat().st_size > 250_000 and quality > 45:
        quality -= 5
        image.save(image_path, quality=quality, optimize=True)
    scale = 1.0
    while image_path.stat().st_size > 250_000:
        scale *= 0.9
        width = max(128, int(size * scale) // 8 * 8)
        image = image.resize((width, width))
        image.save(image_path, quality=quality, optimize=True)
        if width == 128 and image_path.stat().st_size > 250_000:
            raise ValueError("could not compress image below the local IPFS raw-block limit")
    if quality < 92 or scale < 1:
        log(f"      optimized size to {image_path.stat().st_size / 1024:.1f} KiB (quality {quality}, {image.width}x{image.height})")

    image_cid = ipfs_cid_v1(image_path.read_bytes())
    log(f"[2/4] Image  -> {image_path.name}  CID {image_cid}")
    metadata = {
        "name": f"SentientNode - {name}",
        "description": (
            f"A SentientNode badge of the PortunusCOIN University Rewards program, awarded for "
            f"\"{achievement}\". Its neural lattice was generated by AI from the traits below "
            f"and grows as its holder earns new achievements."
        ),
        "image": f"ipfs://{image_cid}",
        "attributes": [
            {"trait_type": "Node Class", "value": node_class},
            {"trait_type": "Faculty", "value": faculty},
            {"trait_type": "Achievement", "value": achievement},
            {"trait_type": "Core Color", "value": core_color},
            {"trait_type": "Rarity", "value": RARITY[level]},
            {"display_type": "number", "trait_type": "Evolution Level", "value": level},
        ],
        "ai_provenance": {
            "image_model": MODEL_ID, "prompt": prompt, "seed": seed, "steps": steps,
            "guidance_scale": 0.0, "size": f"{size}x{size}",
            "generated_at": datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat(),
        },
    }
    metadata_path = out / "metadata" / f"{stem}.json"
    metadata_path.write_text(json.dumps(metadata, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    metadata_cid = ipfs_cid_v1(metadata_path.read_bytes())
    log(f"[3/4] Metadata -> {metadata_path.name}  CID {metadata_cid}")
    token_uri = f"ipfs://{metadata_cid}"
    log(f"[4/4] tokenURI for signed mint: {token_uri}")

    manifest_path = out / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    entry = {"image": image_path.name, "image_cid": image_cid, "metadata": metadata_path.name,
             "metadata_cid": metadata_cid, "token_uri": token_uri}
    manifest[stem] = entry
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return {"stem": stem, **entry}


def main():
    if "--options-json" in sys.argv[1:]:
        print(json.dumps(options()))
        return

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    # A generated artwork has a job ID, not a predicted on-chain token ID. The
    # token ID is assigned only after the signed mint transaction succeeds.
    ap.add_argument("--job-id", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--node-class", choices=CLASS_MOTIFS, required=True)
    ap.add_argument("--core-color", required=True)
    ap.add_argument("--level", type=int, choices=EVOLUTION, default=1)
    ap.add_argument("--achievement", required=True)
    ap.add_argument("--faculty", default="Artificial Intelligence")
    ap.add_argument("--seed", type=int, required=True)
    ap.add_argument("--steps", type=int, default=4)
    ap.add_argument("--size", type=int, choices=range(128, 1025, 8), default=384,
                    help="square output size; 384 is suited to the local 4 GB GPU")
    ap.add_argument("--out-dir", type=pathlib.Path, default=OUT,
                    help="where images/, metadata/ and manifest.json are written (default: ./output)")
    args = ap.parse_args()
    generate_artwork(args.job_id, args.name, args.node_class, args.core_color, args.level,
                     args.achievement, args.seed, args.out_dir, args.faculty, args.steps, args.size)


if __name__ == "__main__":
    main()
