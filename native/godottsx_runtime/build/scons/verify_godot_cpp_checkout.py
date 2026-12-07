#!/usr/bin/env python
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys


REPO_ROOT = Path(__file__).resolve().parents[4]
DEFAULT_CHECKOUT_PATH = REPO_ROOT / ".tools" / "godot-cpp"
DEFAULT_LOCK_PATH = REPO_ROOT / "third_party" / "godot-cpp-patches" / "godot-cpp-lock.json"
GIT_REPOSITORY_ENVIRONMENT_VARIABLES = (
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
)
GIT_PATH_POINTER_MAX_BYTES = 4096


def _display(value):
    return json.dumps(value, ensure_ascii=False, indent=2)


def _absolute_path(value):
    return Path(os.path.abspath(os.fspath(value)))


def _sha256_file(file_path):
    digest = hashlib.sha256()
    with open(file_path, "rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _normalize_locked_path(value, field_name):
    if not isinstance(value, str) or not value:
        raise RuntimeError(
            f"{field_name} 无效。期望: 非空相对路径；实际: {_display(value)}"
        )
    normalized = value.replace("\\", "/")
    segments = normalized.split("/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized) or any(
        segment in ("", ".", "..") for segment in segments
    ):
        raise RuntimeError(
            f"{field_name} 无效。期望: 仓库内规范相对路径；实际: {_display(value)}"
        )
    return normalized


def _resolve_locked_path(root_path, relative_path, field_name):
    normalized = _normalize_locked_path(relative_path, field_name)
    absolute_root = _absolute_path(root_path)
    absolute_path = _absolute_path(absolute_root.joinpath(*normalized.split("/")))
    try:
        absolute_path.relative_to(absolute_root)
    except ValueError as error:
        raise RuntimeError(
            f"{field_name} 越出允许目录。期望根目录: {absolute_root}；实际路径: {absolute_path}"
        ) from error
    return normalized, absolute_path


def _assert_safe_path(root_path, target_path, field_name):
    absolute_root = _absolute_path(root_path)
    absolute_target = _absolute_path(target_path)
    try:
        lexical_relative = os.path.relpath(absolute_target, absolute_root)
    except ValueError as error:
        raise RuntimeError(
            f"{field_name} 无法计算相对路径。期望根目录: {absolute_root}；实际路径: {absolute_target}"
        ) from error
    if lexical_relative == os.pardir or lexical_relative.startswith(f"{os.pardir}{os.sep}"):
        raise RuntimeError(
            f"{field_name} 越出允许根目录。期望根目录: {absolute_root}；实际路径: {absolute_target}"
        )
    real_root = _absolute_path(os.path.realpath(absolute_root))
    real_target = _absolute_path(os.path.realpath(absolute_target))
    try:
        real_relative = os.path.relpath(real_target, real_root)
    except ValueError as error:
        raise RuntimeError(
            f"{field_name} 的真实路径无法计算。期望根目录: {real_root}；实际路径: {real_target}"
        ) from error
    if real_relative == os.pardir or real_relative.startswith(f"{os.pardir}{os.sep}"):
        raise RuntimeError(
            f"{field_name} 的真实路径越出允许根目录。期望根目录: {real_root}；实际路径: {real_target}"
        )
    current_path = absolute_root
    if os.path.lexists(current_path):
        root_stat = os.lstat(current_path)
        if stat.S_ISLNK(root_stat.st_mode) or getattr(root_stat, "st_file_attributes", 0) & 0x400:
            raise RuntimeError(
                f"{field_name} 包含 symlink/reparse 根路径。实际路径: {current_path}；"
                "期望: 无符号链接或 reparse；实际: symlink/reparse"
            )
    if lexical_relative == os.curdir:
        return
    for segment in lexical_relative.split(os.sep):
        current_path = os.path.join(current_path, segment)
        if not os.path.lexists(current_path):
            continue
        component_stat = os.lstat(current_path)
        if stat.S_ISLNK(component_stat.st_mode) or getattr(component_stat, "st_file_attributes", 0) & 0x400:
            raise RuntimeError(
                f"{field_name} 包含 symlink/reparse 路径组件。实际路径: {current_path}；"
                "期望: 无符号链接或越界 reparse；实际: symlink/reparse"
            )


def _assert_real_directory(directory_path, field_name):
    absolute_path = _absolute_path(directory_path)
    if not os.path.lexists(absolute_path):
        raise RuntimeError(f"{field_name}不存在。实际路径: {absolute_path}")
    directory_stat = os.lstat(absolute_path)
    is_reparse = getattr(directory_stat, "st_file_attributes", 0) & 0x400
    if stat.S_ISLNK(directory_stat.st_mode) or is_reparse or not stat.S_ISDIR(directory_stat.st_mode):
        raise RuntimeError(f"{field_name}必须是真实目录。实际路径: {absolute_path}")
    _assert_safe_path(Path(absolute_path.anchor), absolute_path, field_name)
    return absolute_path


def _read_git_path_pointer(pointer_path, prefix, field_name):
    absolute_pointer_path = _absolute_path(pointer_path)
    if not os.path.lexists(absolute_pointer_path):
        raise RuntimeError(f"{field_name}不存在。实际路径: {absolute_pointer_path}")
    pointer_stat = os.lstat(absolute_pointer_path)
    is_reparse = getattr(pointer_stat, "st_file_attributes", 0) & 0x400
    if (
        stat.S_ISLNK(pointer_stat.st_mode)
        or is_reparse
        or not stat.S_ISREG(pointer_stat.st_mode)
        or pointer_stat.st_size < 1
        or pointer_stat.st_size > GIT_PATH_POINTER_MAX_BYTES
    ):
        raise RuntimeError(f"{field_name}必须是有界真实文件。实际路径: {absolute_pointer_path}")
    with open(absolute_pointer_path, "r", encoding="utf-8", newline="") as source:
        text = source.read()
    expression = rf"^{re.escape(prefix)}([^\r\n]+)(?:\r?\n)?$" if prefix else r"^([^\r\n]+)(?:\r?\n)?$"
    match = re.fullmatch(expression, text)
    value = match.group(1) if match else ""
    if not value or value != value.strip() or "\0" in value:
        raise RuntimeError(f"{field_name}格式无效。实际路径: {absolute_pointer_path}")
    return _absolute_path(absolute_pointer_path.parent / value)


def _assert_trusted_git_directory(checkout_path):
    absolute_checkout_path = _absolute_path(checkout_path)
    checkout_anchor = Path(absolute_checkout_path.anchor)
    _assert_safe_path(checkout_anchor, absolute_checkout_path, "checkout 路径祖先")
    git_entry = absolute_checkout_path / ".git"
    if not os.path.lexists(git_entry):
        raise RuntimeError(
            f".git 信任边界校验失败。实际路径: {git_entry}；"
            "期望: checkout 内真实 .git 目录或合法 linked-worktree 指针；实际: 不存在"
        )
    git_entry_stat = os.lstat(git_entry)
    is_reparse = getattr(git_entry_stat, "st_file_attributes", 0) & 0x400
    if stat.S_ISLNK(git_entry_stat.st_mode) or is_reparse:
        raise RuntimeError(
            f".git 信任边界校验失败。实际路径: {git_entry}；"
            "期望: 真实目录或真实 linked-worktree 指针文件；实际: symlink/junction/reparse"
        )
    if stat.S_ISDIR(git_entry_stat.st_mode):
        _assert_safe_path(absolute_checkout_path, git_entry, ".git 信任目录")
        return git_entry
    if not stat.S_ISREG(git_entry_stat.st_mode):
        raise RuntimeError(f".git 信任边界校验失败。实际路径: {git_entry}；实际: 非文件或目录")

    _assert_safe_path(absolute_checkout_path, git_entry, ".git linked-worktree 指针")
    git_directory = _assert_real_directory(
        _read_git_path_pointer(git_entry, "gitdir: ", ".git linked-worktree 指针"),
        "linked-worktree gitdir",
    )
    common_directory = _assert_real_directory(
        _read_git_path_pointer(git_directory / "commondir", "", "linked-worktree commondir 指针"),
        "linked-worktree common dir",
    )
    worktrees_directory = common_directory / "worktrees"
    try:
        relative_admin_path = git_directory.relative_to(worktrees_directory)
    except ValueError as error:
        raise RuntimeError(
            f".git linked-worktree 管理目录越界。期望根目录: {worktrees_directory}；实际路径: {git_directory}"
        ) from error
    if len(relative_admin_path.parts) != 1:
        raise RuntimeError(
            f".git linked-worktree 管理目录层级无效。期望根目录: {worktrees_directory}；实际路径: {git_directory}"
        )
    _assert_real_directory(common_directory / "objects", "linked-worktree object database")
    checkout_back_pointer = _read_git_path_pointer(
        git_directory / "gitdir",
        "",
        "linked-worktree checkout 反向指针",
    )
    if not os.path.samefile(checkout_back_pointer, git_entry):
        raise RuntimeError(
            f".git linked-worktree 反向指针不匹配。期望: {git_entry}；实际: {checkout_back_pointer}"
        )
    return git_directory


def _require_sha256(value, field_name):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value):
        raise RuntimeError(
            f"{field_name} 无效。期望: 64 位小写 SHA256；实际: {_display(value)}"
        )


def _require_object(value, field_name):
    if not isinstance(value, dict):
        raise RuntimeError(
            f"{field_name} 无效。期望: JSON 对象；实际: {_display(value)}"
        )


def _reject_non_finite_json_constant(value):
    raise ValueError(f"JSON 非法数值常量不允许使用。期望: 有限 JSON 数值；实际: {value}")


def _read_and_validate_lock(lock_path):
    absolute_lock_path = _absolute_path(lock_path)
    if not absolute_lock_path.exists():
        raise RuntimeError(
            f"lock 文件不存在。期望路径: {absolute_lock_path}；实际: 不存在"
        )
    _assert_safe_path(absolute_lock_path.parent, absolute_lock_path, "lock 文件")
    try:
        with open(absolute_lock_path, "r", encoding="utf-8") as source:
            lock = json.load(source, parse_constant=_reject_non_finite_json_constant)
    except (OSError, ValueError) as error:
        raise RuntimeError(
            f"lock 文件无法解析。实际路径: {absolute_lock_path}；实际错误: {error}"
        ) from error

    _require_object(lock, "lock")
    if lock.get("schemaVersion") != 1:
        raise RuntimeError(
            f"lock schemaVersion 不支持。期望: 1；实际: {_display(lock.get('schemaVersion'))}"
        )
    upstream = lock.get("upstream")
    _require_object(upstream, "lock.upstream")
    upstream_url = upstream.get("url")
    if not isinstance(upstream_url, str) or not upstream_url:
        raise RuntimeError(
            f"lock.upstream.url 无效。期望: 非空 URL；实际: {_display(upstream_url)}"
        )
    base_sha = upstream.get("baseSha")
    if not isinstance(base_sha, str) or not re.fullmatch(r"[0-9a-f]{40}", base_sha):
        raise RuntimeError(
            f"lock.upstream.baseSha 无效。期望: 40 位小写 Git SHA；实际: {_display(base_sha)}"
        )

    raw_patches = lock.get("patches")
    if not isinstance(raw_patches, list) or not raw_patches:
        raise RuntimeError(
            f"lock.patches 无效。期望: 至少一个 patch；实际: {_display(raw_patches)}"
        )
    lock_dir = absolute_lock_path.parent
    _assert_safe_path(lock_dir.parent, lock_dir, "lock 目录")
    patches = []
    for index, entry in enumerate(raw_patches):
        _require_object(entry, f"lock.patches[{index}]")
        expected_order = index + 1
        if entry.get("order") != expected_order:
            raise RuntimeError(
                f"patch 顺序无效。期望 lock.patches[{index}].order: {expected_order}；实际: {_display(entry.get('order'))}"
            )
        normalized, absolute_path = _resolve_locked_path(
            lock_dir, entry.get("file"), f"lock.patches[{index}].file"
        )
        patch_sha256 = entry.get("sha256")
        _require_sha256(patch_sha256, f"lock.patches[{index}].sha256")
        patches.append(
            {
                "order": expected_order,
                "file": normalized,
                "absolute_path": absolute_path,
                "sha256": patch_sha256,
            }
        )

    checkout = lock.get("checkout")
    _require_object(checkout, "lock.checkout")
    raw_allowed_dirty_files = checkout.get("allowedDirtyFiles")
    if not isinstance(raw_allowed_dirty_files, list):
        raise RuntimeError(
            "lock.checkout.allowedDirtyFiles 无效。期望: 路径数组；"
            f"实际: {_display(raw_allowed_dirty_files)}"
        )
    allowed_dirty_files = [
        _normalize_locked_path(
            file_path, f"lock.checkout.allowedDirtyFiles[{index}]"
        )
        for index, file_path in enumerate(raw_allowed_dirty_files)
    ]
    if len(set(allowed_dirty_files)) != len(allowed_dirty_files):
        raise RuntimeError(
            "lock.checkout.allowedDirtyFiles 存在重复项。期望: 唯一路径；"
            f"实际: {_display(allowed_dirty_files)}"
        )

    raw_result_files = checkout.get("resultFiles")
    if not isinstance(raw_result_files, list):
        raise RuntimeError(
            "lock.checkout.resultFiles 无效。期望: 结果文件数组；"
            f"实际: {_display(raw_result_files)}"
        )
    result_files = []
    for index, entry in enumerate(raw_result_files):
        _require_object(entry, f"lock.checkout.resultFiles[{index}]")
        result_path = _normalize_locked_path(
            entry.get("path"), f"lock.checkout.resultFiles[{index}].path"
        )
        result_sha256 = entry.get("sha256")
        _require_sha256(result_sha256, f"lock.checkout.resultFiles[{index}].sha256")
        result_files.append({"path": result_path, "sha256": result_sha256})

    result_paths = [entry["path"] for entry in result_files]
    if len(set(result_paths)) != len(result_paths):
        raise RuntimeError(
            "lock.checkout.resultFiles 存在重复路径。期望: 唯一路径；"
            f"实际: {_display(result_paths)}"
        )
    if sorted(allowed_dirty_files) != sorted(result_paths):
        raise RuntimeError(
            "lock 的 dirty 文件与结果文件不一致。"
            f"期望结果路径: {_display(sorted(allowed_dirty_files))}；"
            f"实际结果路径: {_display(sorted(result_paths))}"
        )
    forbidden_build_paths = [
        file_path
        for file_path in allowed_dirty_files + result_paths
        if re.match(r"^(?:bin|gen)(?:/|$)", file_path)
    ]
    if forbidden_build_paths:
        raise RuntimeError(
            "lock 包含禁止的构建产物。期望: 不记录 bin/ 或 gen/；"
            f"实际: {_display(forbidden_build_paths)}"
        )

    return {
        "schemaVersion": 1,
        "upstream": {"url": upstream_url, "baseSha": base_sha},
        "patches": patches,
        "checkout": {
            "allowedDirtyFiles": allowed_dirty_files,
            "resultFiles": result_files,
        },
        "lock_directory": lock_dir,
        "absolute_path": absolute_lock_path,
    }


def _verify_patch_files(lock):
    for patch in lock["patches"]:
        patch_path = patch["absolute_path"]
        if not patch_path.exists():
            raise RuntimeError(
                f"patch 文件不存在。期望路径: {patch_path}；实际: 不存在（order={patch['order']}）"
            )
        _assert_safe_path(lock["lock_directory"], patch_path, f"patch 文件 {patch_path}")
        actual_sha256 = _sha256_file(patch_path)
        if actual_sha256 != patch["sha256"]:
            raise RuntimeError(
                f"patch SHA256 不匹配。实际路径: {patch_path}；"
                f"期望: {patch['sha256']}；实际: {actual_sha256}"
            )


def _sanitized_git_environment():
    environment = os.environ.copy()
    for variable in list(environment):
        normalized_variable = variable.upper()
        if (
            normalized_variable.startswith("GIT_")
            or normalized_variable in GIT_REPOSITORY_ENVIRONMENT_VARIABLES
        ):
            environment.pop(variable, None)
    environment["GIT_CONFIG_NOSYSTEM"] = "1"
    environment["GIT_CONFIG_GLOBAL"] = os.devnull
    environment["GIT_OPTIONAL_LOCKS"] = "0"
    environment["GIT_TERMINAL_PROMPT"] = "0"
    environment["LC_ALL"] = "C"
    return environment


def _run_git(checkout_path, arguments, binary=False, allowed_returncodes=(0,)):
    # The verifier deliberately disables user/system Git configuration. Trust
    # only this already-resolved checkout for the read-only queries below;
    # never re-enable arbitrary global safe.directory entries.
    result = subprocess.run(
        ["git", "-c", f"safe.directory={Path(checkout_path).resolve().as_posix()}", "-C", str(checkout_path), *arguments],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=_sanitized_git_environment(),
        check=False,
    )
    if result.returncode not in allowed_returncodes:
        stderr = result.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(
            f"Git 命令失败。实际路径: {checkout_path}；期望退出码: 0；"
            f"实际退出码: {result.returncode}；实际错误: {stderr or '<空>'}"
        )
    if binary:
        return result.stdout
    return result.stdout.decode("utf-8", errors="replace")


def _read_local_git_config(checkout_path, key, allowed_values, default_value):
    value = _run_git(
        checkout_path,
        ["config", "--local", "--get", key],
        allowed_returncodes=(0, 1),
    ).strip()
    normalized = value or default_value
    if normalized not in allowed_values:
        raise RuntimeError(
            f"Git local {key} 配置无效。实际路径: {checkout_path}；"
            f"期望: {_display(allowed_values)}；实际: {_display(normalized)}"
        )
    return normalized


def _read_line_ending_config(checkout_path):
    return {
        "autocrlf": _read_local_git_config(
            checkout_path, "core.autocrlf", ("true", "false", "input"), "false"
        ),
        "eol": _read_local_git_config(
            checkout_path, "core.eol", ("lf", "crlf", "native"), "native"
        ),
    }


def _parse_porcelain_status(status_bytes):
    chunks = status_bytes.decode("utf-8", errors="replace").split("\0")
    entries = []
    index = 0
    while index < len(chunks):
        record = chunks[index]
        index += 1
        if not record:
            continue
        if len(record) < 4 or record[2] != " ":
            entries.append({"status": "??", "path": f"<无法解析:{record}>"})
            continue
        status = record[:2]
        entries.append({"status": status, "path": record[3:].replace("\\", "/")})
        if re.search(r"[RC]", status) and index < len(chunks):
            index += 1
    return entries


def _parse_index_flags(index_bytes):
    entries = []
    for record in index_bytes.decode("utf-8", errors="replace").split("\0"):
        if record:
            entries.append({"flag": record[0], "path": record[2:].replace("\\", "/")})
    return entries


def _read_index_flags(checkout_path):
    return _parse_index_flags(
        _run_git(checkout_path, ["ls-files", "-v", "-z"], binary=True)
    )


def _assert_no_hidden_index_flags(state):
    hidden_flags = [
        entry
        for entry in state["index_flags"]
        if entry["flag"] == "S" or re.fullmatch(r"[a-z]", entry["flag"])
    ]
    if hidden_flags:
        raise RuntimeError(
            "Git index flags 不允许隐藏 tracked 文件。"
            f"实际路径: {state['checkout_path']}；"
            "期望: 无 skip-worktree/assume-unchanged 标志；"
            f"实际: {_display(hidden_flags)}"
        )


def _read_checkout_state(checkout_path):
    absolute_checkout_path = _absolute_path(checkout_path)
    _assert_trusted_git_directory(absolute_checkout_path)
    if not absolute_checkout_path.exists():
        raise RuntimeError(
            f"godot-cpp checkout 不存在。期望路径: {absolute_checkout_path}；实际: 不存在"
        )
    if not absolute_checkout_path.is_dir():
        raise RuntimeError(
            f"godot-cpp checkout 不是目录。期望路径: {absolute_checkout_path}；实际: 非目录"
        )
    head = _run_git(absolute_checkout_path, ["rev-parse", "HEAD"]).strip()
    upstream_url = _run_git(
        absolute_checkout_path, ["remote", "get-url", "origin"]
    ).strip()
    status = _parse_porcelain_status(
        _run_git(
            absolute_checkout_path,
            ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
            binary=True,
        )
    )
    index_flags = _read_index_flags(absolute_checkout_path)
    line_ending_config = _read_line_ending_config(absolute_checkout_path)
    return {
        "checkout_path": absolute_checkout_path,
        "head": head,
        "upstream_url": upstream_url,
        "status": status,
        "index_flags": index_flags,
        "line_ending_config": line_ending_config,
    }


def _assert_repository_identity(lock, state):
    if state["upstream_url"] != lock["upstream"]["url"]:
        raise RuntimeError(
            f"godot-cpp upstream URL 不匹配。实际路径: {state['checkout_path']}；"
            f"期望: {lock['upstream']['url']}；实际: {state['upstream_url']}"
        )
    if state["head"] != lock["upstream"]["baseSha"]:
        raise RuntimeError(
            f"godot-cpp HEAD 不匹配。实际路径: {state['checkout_path']}；"
            f"期望: {lock['upstream']['baseSha']}；实际: {state['head']}"
        )


def _assert_applied_state(lock, state):
    _assert_no_hidden_index_flags(state)
    expected_dirty_files = sorted(lock["checkout"]["allowedDirtyFiles"])
    actual_dirty_files = sorted(entry["path"] for entry in state["status"])
    if actual_dirty_files != expected_dirty_files:
        raise RuntimeError(
            f"godot-cpp dirty 文件集合不匹配。实际路径: {state['checkout_path']}；"
            f"期望: {_display(expected_dirty_files)}；实际: {_display(actual_dirty_files)}；"
            f"实际状态: {_display(state['status'])}"
        )

    for result_file in lock["checkout"]["resultFiles"]:
        _, absolute_path = _resolve_locked_path(
            state["checkout_path"],
            result_file["path"],
            f"结果文件 {result_file['path']}",
        )
        _assert_safe_path(state["checkout_path"], absolute_path, f"结果文件 {result_file['path']}")
        if not absolute_path.exists():
            raise RuntimeError(
                f"结果文件不存在。实际路径: {absolute_path}；"
                f"期望 SHA256: {result_file['sha256']}；实际: 不存在"
            )
        actual_sha256 = _sha256_file(absolute_path)
        if actual_sha256 != result_file["sha256"]:
            raise RuntimeError(
                f"结果文件 SHA256 不匹配。实际路径: {absolute_path}；"
                f"期望: {result_file['sha256']}；实际: {actual_sha256}"
            )


def verify_godot_cpp_checkout(checkout_path, lock_path):
    absolute_checkout_path = _absolute_path(checkout_path)
    try:
        lock = _read_and_validate_lock(lock_path)
        _verify_patch_files(lock)
        state = _read_checkout_state(absolute_checkout_path)
        _assert_repository_identity(lock, state)
        _assert_applied_state(lock, state)
        return state
    except (OSError, RuntimeError) as error:
        raise RuntimeError(
            f"godot-cpp checkout 校验失败。实际路径: {absolute_checkout_path}\n{error}"
        ) from error


def _parse_arguments(arguments):
    options = {
        "checkout_path": DEFAULT_CHECKOUT_PATH,
        "lock_path": DEFAULT_LOCK_PATH,
    }
    index = 0
    while index < len(arguments):
        argument = arguments[index]
        if argument not in ("--checkout", "--lock"):
            raise RuntimeError(
                "命令行参数无效。期望: --checkout <路径> 或 --lock <路径>；"
                f"实际: {_display(argument)}"
            )
        if index + 1 >= len(arguments):
            raise RuntimeError(
                f"命令行参数缺少值。期望: {argument} <路径>；实际: 未提供"
            )
        if argument == "--checkout":
            options["checkout_path"] = _absolute_path(arguments[index + 1])
        else:
            options["lock_path"] = _absolute_path(arguments[index + 1])
        index += 2
    return options


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
    options = {
        "checkout_path": DEFAULT_CHECKOUT_PATH,
        "lock_path": DEFAULT_LOCK_PATH,
    }
    try:
        options = _parse_arguments(sys.argv[1:])
        state = verify_godot_cpp_checkout(
            options["checkout_path"], options["lock_path"]
        )
        print(
            "godot-cpp checkout 校验通过。"
            f"实际路径: {state['checkout_path']}；HEAD: {state['head']}"
        )
        return 0
    except RuntimeError as error:
        print(
            "[godot-cpp 校验失败] "
            f"实际路径: {_absolute_path(options['checkout_path'])}；"
            f"期望: 完全符合 lock；实际错误: {error}",
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    sys.exit(main())
