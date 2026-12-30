#include "godottsx_host_disk_pack.h"

#include "core/io/file_access_encrypted.h"
#include "core/io/file_access_patched.h"
#include "core/object/script_language.h"
#include "core/version.h"

#include <cstring>

#ifdef WEB_ENABLED
#include <emscripten/emscripten.h>

// 零 i64 BigInt、零异常标签、兼容全平台小游戏严格 WASM 约束的 JS 磁盘按偏移直读桥接。
// 宿主（微信/抖音/快手/快游戏）通过 globalThis.__godottsxHostDiskPackIo 提供：
//   open(pathStr) -> hostHandle (> 0)
//   size(hostHandle) -> byteLength (>= 0)
//   read(hostHandle, offsetNumber, dstUint8View) -> bytesRead (>= 0)
//   close(hostHandle) -> void
EM_JS(int32_t, godottsx_js_host_disk_open, (const uint8_t *p_path_ptr, uint32_t p_path_len), {
	var io = globalThis.__godottsxHostDiskPackIo || (globalThis.GameGlobal && globalThis.GameGlobal.__godottsxHostDiskPackIo);
	if (!io || typeof io.open !== "function") {
		return -1;
	}
	var pathStr = UTF8ToString(p_path_ptr, p_path_len);
	try {
		var h = io.open(pathStr);
		return (typeof h === "number" && h > 0) ? (h | 0) : -2;
	} catch (_e) {
		return -3;
	}
});

EM_JS(int32_t, godottsx_js_host_disk_size, (int32_t p_handle, uint32_t *p_out_lo_hi), {
	var io = globalThis.__godottsxHostDiskPackIo || (globalThis.GameGlobal && globalThis.GameGlobal.__godottsxHostDiskPackIo);
	if (!io || typeof io.size !== "function") {
		return -1;
	}
	try {
		var sz = Number(io.size(p_handle));
		if (!Number.isFinite(sz) || sz < 0) {
			return -2;
		}
		var lo = sz >>> 0;
		var hi = Math.floor(sz / 4294967296) >>> 0;
		HEAPU32[p_out_lo_hi >>> 2] = lo;
		HEAPU32[(p_out_lo_hi >>> 2) + 1] = hi;
		return 0;
	} catch (_e) {
		return -3;
	}
});

EM_JS(int32_t, godottsx_js_host_disk_read, (int32_t p_handle, uint32_t p_pos_lo, uint32_t p_pos_hi, uint8_t *p_dst_ptr, uint32_t p_len), {
	var io = globalThis.__godottsxHostDiskPackIo || (globalThis.GameGlobal && globalThis.GameGlobal.__godottsxHostDiskPackIo);
	if (!io || typeof io.read !== "function") {
		return -1;
	}
	if (p_len === 0) {
		return 0;
	}
	try {
		var pos = (p_pos_hi >>> 0) * 4294967296 + (p_pos_lo >>> 0);
		var dstView = HEAPU8.subarray(p_dst_ptr >>> 0, (p_dst_ptr >>> 0) + (p_len >>> 0));
		var n = io.read(p_handle, pos, dstView);
		return (typeof n === "number" && n >= 0) ? (n | 0) : -2;
	} catch (_e) {
		return -3;
	}
});

EM_JS(void, godottsx_js_host_disk_close, (int32_t p_handle), {
	var io = globalThis.__godottsxHostDiskPackIo || (globalThis.GameGlobal && globalThis.GameGlobal.__godottsxHostDiskPackIo);
	if (io && typeof io.close === "function" && p_handle > 0) {
		try {
			io.close(p_handle);
		} catch (_e) {}
	}
});

#else

static int32_t godottsx_js_host_disk_open(const uint8_t *, uint32_t) { return -1; }
static int32_t godottsx_js_host_disk_size(int32_t, uint32_t *) { return -1; }
static int32_t godottsx_js_host_disk_read(int32_t, uint32_t, uint32_t, uint8_t *, uint32_t) { return -1; }
static void godottsx_js_host_disk_close(int32_t) {}

#endif

namespace {

static constexpr uint32_t HOST_DISK_READ_AHEAD_BYTES = 65536; // 64 KiB 预读缓冲窗口

class FileAccessHostDiskSlice : public FileAccess {
	GDSOFTCLASS(FileAccessHostDiskSlice, FileAccess);

	int32_t host_handle = 0;
	String virtual_path;
	uint64_t slice_base = 0;
	uint64_t slice_size = 0;
	uint32_t retained_pack_id = 0;
	mutable uint64_t pos = 0;
	mutable bool eof = false;
	mutable Error last_err = OK;

	mutable uint8_t read_cache[HOST_DISK_READ_AHEAD_BYTES];
	mutable uint64_t cache_abs_pos = 0;
	mutable uint32_t cache_valid_len = 0;

	Error open_internal(const String &p_path, int p_mode_flags) override {
		(void)p_path;
		(void)p_mode_flags;
		return ERR_UNAVAILABLE;
	}
	uint64_t _get_modified_time(const String &) override { return 0; }
	uint64_t _get_access_time(const String &) override { return 0; }
	int64_t _get_size(const String &) override { return -1; }
	BitField<FileAccess::UnixPermissionFlags> _get_unix_permissions(const String &) override { return 0; }
	Error _set_unix_permissions(const String &, BitField<FileAccess::UnixPermissionFlags>) override { return FAILED; }
	bool _get_hidden_attribute(const String &) override { return false; }
	Error _set_hidden_attribute(const String &, bool) override { return ERR_UNAVAILABLE; }
	bool _get_read_only_attribute(const String &) override { return true; }
	Error _set_read_only_attribute(const String &, bool) override { return ERR_UNAVAILABLE; }

	int32_t raw_host_read(uint64_t p_abs_offset, uint8_t *p_dst, uint32_t p_len) const {
		if (host_handle <= 0 || p_len == 0) {
			return 0;
		}
		const uint32_t pos_lo = static_cast<uint32_t>(p_abs_offset & 0xFFFFFFFFULL);
		const uint32_t pos_hi = static_cast<uint32_t>((p_abs_offset >> 32) & 0xFFFFFFFFULL);
		return godottsx_js_host_disk_read(host_handle, pos_lo, pos_hi, p_dst, p_len);
	}

public:
	FileAccessHostDiskSlice(int32_t p_host_handle, const String &p_path, uint64_t p_base, uint64_t p_size, uint32_t p_layer_pack_id) {
		host_handle = p_host_handle;
		virtual_path = p_path;
		slice_base = p_base;
		slice_size = p_size;
		retained_pack_id = p_layer_pack_id;
		pos = 0;
		eof = false;
		last_err = OK;
		cache_abs_pos = 0;
		cache_valid_len = 0;
		if (retained_pack_id != 0 && PackedData::get_singleton() != nullptr) {
			PackedData::get_singleton()->retain_pack_open_file(retained_pack_id);
		}
	}

	~FileAccessHostDiskSlice() override {
		close();
	}

	bool is_open() const override {
		return host_handle > 0;
	}

	String get_path() const override { return virtual_path; }
	String get_path_absolute() const override { return virtual_path; }

	void seek(uint64_t p_position) override {
		if (p_position > slice_size) {
			eof = true;
			pos = slice_size;
		} else {
			eof = false;
			pos = p_position;
		}
	}

	void seek_end(int64_t p_position = 0) override {
		int64_t target = static_cast<int64_t>(slice_size) + p_position;
		if (target < 0) {
			target = 0;
		}
		seek(static_cast<uint64_t>(target));
	}

	uint64_t get_position() const override { return pos; }
	uint64_t get_length() const override { return slice_size; }
	bool eof_reached() const override { return eof; }

	uint64_t get_buffer(uint8_t *p_dst, uint64_t p_length) const override {
		if (host_handle <= 0 || (!p_dst && p_length > 0)) {
			last_err = ERR_FILE_CANT_READ;
			return 0;
		}
		if (eof || p_length == 0) {
			return 0;
		}

		uint64_t remaining_in_slice = (pos < slice_size) ? (slice_size - pos) : 0;
		uint64_t to_read = p_length;
		if (to_read > remaining_in_slice) {
			to_read = remaining_in_slice;
			eof = true;
		}
		if (to_read == 0) {
			return 0;
		}

		uint64_t total_copied = 0;
		while (total_copied < to_read) {
			const uint64_t abs_cur = slice_base + pos;
			const uint64_t left = to_read - total_copied;

			// 1. 命中 64 KiB 预读缓冲窗口：零 JS 跨界调用
			if (cache_valid_len > 0 && abs_cur >= cache_abs_pos && abs_cur < cache_abs_pos + cache_valid_len) {
				const uint64_t cache_off = abs_cur - cache_abs_pos;
				const uint64_t avail = static_cast<uint64_t>(cache_valid_len) - cache_off;
				const uint64_t take = left < avail ? left : avail;
				memcpy(p_dst + total_copied, read_cache + cache_off, static_cast<size_t>(take));
				pos += take;
				total_copied += take;
				continue;
			}

			// 2. 大块读取（>= 64 KiB）直接读入目标缓冲，避免二次拷贝
			if (left >= HOST_DISK_READ_AHEAD_BYTES) {
				const uint32_t chunk = left > 0x10000000ULL ? 0x10000000U : static_cast<uint32_t>(left);
				const int32_t n = raw_host_read(abs_cur, p_dst + total_copied, chunk);
				if (n <= 0) {
					last_err = ERR_FILE_CANT_READ;
					eof = true;
					break;
				}
				pos += static_cast<uint64_t>(n);
				total_copied += static_cast<uint64_t>(n);
				continue;
			}

			// 3. 小块读取：回填 64 KiB 预读缓冲，合并后续碎片小读
			const uint64_t slice_end_abs = slice_base + slice_size;
			const uint64_t max_window = slice_end_abs - abs_cur;
			const uint32_t fetch_len = max_window < HOST_DISK_READ_AHEAD_BYTES
					? static_cast<uint32_t>(max_window)
					: HOST_DISK_READ_AHEAD_BYTES;
			const int32_t n = raw_host_read(abs_cur, read_cache, fetch_len);
			if (n <= 0) {
				cache_valid_len = 0;
				last_err = ERR_FILE_CANT_READ;
				eof = true;
				break;
			}
			cache_abs_pos = abs_cur;
			cache_valid_len = static_cast<uint32_t>(n);
		}

		return total_copied;
	}

	Error get_error() const override {
		if (last_err != OK) {
			return last_err;
		}
		return eof ? ERR_FILE_EOF : OK;
	}

	Error resize(int64_t) override { return ERR_UNAVAILABLE; }
	void flush() override {}
	bool store_buffer(const uint8_t *, uint64_t) override { return false; }
	bool file_exists(const String &) override { return false; }

	void close() override {
		host_handle = 0;
		cache_valid_len = 0;
		if (retained_pack_id != 0) {
			if (PackedData::get_singleton() != nullptr) {
				PackedData::get_singleton()->release_pack_open_file(retained_pack_id);
			}
			retained_pack_id = 0;
		}
	}
};

String utf8_bytes_to_string(const uint8_t *p_ptr, uint32_t p_len) {
	if (!p_ptr || p_len == 0) {
		return String();
	}
	return String::utf8(reinterpret_cast<const char *>(p_ptr), static_cast<int>(p_len));
}

} // namespace

bool PackSourceHostDisk::try_open_pack(const String &p_path, bool p_replace_files, uint64_t p_offset) {
	close_host_handle();

	const CharString utf8 = p_path.utf8();
	const int32_t handle = godottsx_js_host_disk_open(
			reinterpret_cast<const uint8_t *>(utf8.get_data()),
			static_cast<uint32_t>(utf8.length()));
	if (handle <= 0) {
		return false;
	}

	uint32_t size_lo_hi[2] = { 0, 0 };
	if (godottsx_js_host_disk_size(handle, size_lo_hi) != 0) {
		godottsx_js_host_disk_close(handle);
		return false;
	}
	const uint64_t total_size =
			(static_cast<uint64_t>(size_lo_hi[1]) << 32) | static_cast<uint64_t>(size_lo_hi[0]);
	if (total_size < 40 || p_offset >= total_size) {
		godottsx_js_host_disk_close(handle);
		return false;
	}

	host_handle = handle;
	host_file_size = total_size;
	host_path = p_path;

	// 使用带 64 KiB 预读缓冲的宿主切片读取器解析标准 Godot PCK v2/v3 目录表（全程 0 MEMFS 占用）
	Ref<FileAccess> f(memnew(FileAccessHostDiskSlice(host_handle, p_path, 0, total_size, 0)));
	f->seek(p_offset);
	const uint32_t magic = f->get_32();
	if (magic != PACK_HEADER_MAGIC) {
		close_host_handle();
		return false;
	}

	const uint64_t pck_start_pos = p_offset;
	const uint32_t version = f->get_32();
	const uint32_t ver_major = f->get_32();
	const uint32_t ver_minor = f->get_32();
	const uint32_t ver_patch = f->get_32();
	(void)ver_patch;

	if (version != PACK_FORMAT_VERSION_V3 && version != PACK_FORMAT_VERSION_V2) {
		close_host_handle();
		return false;
	}
	if (ver_major > GODOT_VERSION_MAJOR || (ver_major == GODOT_VERSION_MAJOR && ver_minor > GODOT_VERSION_MINOR)) {
		close_host_handle();
		return false;
	}

	const uint32_t pack_flags = f->get_32();
	const bool enc_directory = (pack_flags & PACK_DIR_ENCRYPTED) != 0;
	const bool rel_filebase = (pack_flags & PACK_REL_FILEBASE) != 0;
	const bool sparse_bundle = (pack_flags & PACK_SPARSE_BUNDLE) != 0;

	uint64_t file_base = f->get_64();
	if (version == PACK_FORMAT_VERSION_V3 || (version == PACK_FORMAT_VERSION_V2 && rel_filebase)) {
		file_base += pck_start_pos;
	}

	if (version == PACK_FORMAT_VERSION_V3) {
		const uint64_t dir_offset = f->get_64() + pck_start_pos;
		f->seek(dir_offset);
	} else {
		for (int i = 0; i < 16; i++) {
			f->get_32();
		}
	}

	const uint32_t file_count = f->get_32();
	if (enc_directory) {
		Ref<FileAccessEncrypted> fae;
		fae.instantiate();
		if (fae.is_null()) {
			close_host_handle();
			return false;
		}
		Vector<uint8_t> key;
		key.resize(32);
		for (int i = 0; i < 32; i++) {
			key.write[i] = script_encryption_key[i];
		}
		if (fae->open_and_parse(f, key, FileAccessEncrypted::MODE_READ, false) != OK) {
			close_host_handle();
			return false;
		}
		f = fae;
	}

	PackedData *pd = PackedData::get_singleton();
	for (uint32_t i = 0; i < file_count; i++) {
		const uint32_t sl = f->get_32();
		CharString cs;
		cs.resize_uninitialized(static_cast<int>(sl) + 1);
		f->get_buffer(reinterpret_cast<uint8_t *>(cs.ptrw()), sl);
		cs[sl] = 0;

		const String entry_path = String::utf8(cs.get_data());
		const uint64_t ofs = f->get_64();
		const uint64_t sz = f->get_64();
		uint8_t md5[16];
		f->get_buffer(md5, 16);
		const uint32_t flags = f->get_32();

		if (flags & PACK_FILE_REMOVAL) {
			pd->remove_path(entry_path);
		} else {
			pd->add_path(
					p_path,
					entry_path,
					file_base + ofs,
					sz,
					md5,
					this,
					p_replace_files,
					(flags & PACK_FILE_ENCRYPTED) != 0,
					sparse_bundle,
					(flags & PACK_FILE_DELTA) != 0);
		}
	}

	return true;
}

Ref<FileAccess> PackSourceHostDisk::get_file(const String &p_path, PackedData::PackedFile *p_file) {
	if (host_handle <= 0 || p_file == nullptr) {
		return Ref<FileAccess>();
	}
	Ref<FileAccess> file(memnew(FileAccessHostDiskSlice(
			host_handle,
			p_path,
			p_file->offset,
			p_file->size,
			p_file->layer_pack_id)));

	if (p_file->encrypted) {
		Ref<FileAccessEncrypted> fae;
		fae.instantiate();
		if (fae.is_null()) {
			return Ref<FileAccess>();
		}
		Vector<uint8_t> key;
		key.resize(32);
		for (int i = 0; i < 32; i++) {
			key.write[i] = script_encryption_key[i];
		}
		if (fae->open_and_parse(file, key, FileAccessEncrypted::MODE_READ, false) != OK) {
			return Ref<FileAccess>();
		}
		file = fae;
	}

	if (PackedData::get_singleton()->has_delta_patches(p_path)) {
		Ref<FileAccessPatched> file_patched;
		file_patched.instantiate();
		if (file_patched->open_custom(file) != OK) {
			return Ref<FileAccess>();
		}
		file = file_patched;
	}

	return file;
}

void PackSourceHostDisk::close_host_handle() {
	if (host_handle > 0) {
		godottsx_js_host_disk_close(host_handle);
		host_handle = 0;
	}
	host_file_size = 0;
	host_path.clear();
}

PackSourceHostDisk::~PackSourceHostDisk() {
	close_host_handle();
}

extern "C" {

uint32_t godottsx_pack_capabilities() {
	// bit 0 = LAYERED_UNMOUNT (2B), bit 1 = HOST_DISK_PACK (2A)
	return 0x3U;
}

uint32_t godottsx_pack_mount_layered(const uint8_t *p_path_ptr, uint32_t p_path_len, int32_t p_priority, int32_t p_replace_files) {
	PackedData *pd = PackedData::get_singleton();
	if (!pd || !p_path_ptr || p_path_len == 0) {
		return 0;
	}
	const String pack_path = utf8_bytes_to_string(p_path_ptr, p_path_len);
	return pd->mount_pack_layered(pack_path, p_priority, p_replace_files != 0, 0, nullptr, false);
}

uint32_t godottsx_pack_mount_host_disk(const uint8_t *p_host_path_ptr, uint32_t p_host_path_len, int32_t p_priority, int32_t p_replace_files) {
	PackedData *pd = PackedData::get_singleton();
	if (!pd || !p_host_path_ptr || p_host_path_len == 0) {
		return 0;
	}
	const String host_path = utf8_bytes_to_string(p_host_path_ptr, p_host_path_len);
	PackSourceHostDisk *src = memnew(PackSourceHostDisk);
	const uint32_t pack_id = pd->mount_pack_layered(host_path, p_priority, p_replace_files != 0, 0, src, true);
	if (pack_id == 0) {
		memdelete(src);
	}
	return pack_id;
}

int32_t godottsx_pack_unmount(uint32_t p_pack_id, int32_t p_force) {
	PackedData *pd = PackedData::get_singleton();
	if (!pd || p_pack_id == 0) {
		return -1;
	}
	const Error err = pd->unmount_pack_layered(p_pack_id, p_force != 0);
	if (err == OK) {
		return 0;
	}
	if (err == ERR_BUSY) {
		return 1;
	}
	return -2;
}

int32_t godottsx_pack_active_open_files(uint32_t p_pack_id) {
	PackedData *pd = PackedData::get_singleton();
	if (!pd || p_pack_id == 0) {
		return -1;
	}
	return pd->get_pack_active_open_files(p_pack_id);
}

uint32_t godottsx_pack_mounted_count() {
	PackedData *pd = PackedData::get_singleton();
	return pd ? pd->get_mounted_pack_count() : 0;
}

int32_t godottsx_pack_has_res_path(const uint8_t *p_res_path_ptr, uint32_t p_res_path_len) {
	PackedData *pd = PackedData::get_singleton();
	if (!pd || !p_res_path_ptr || p_res_path_len == 0) {
		return 0;
	}
	const String res_path = utf8_bytes_to_string(p_res_path_ptr, p_res_path_len);
	return pd->has_path(res_path) ? 1 : 0;
}

int32_t godottsx_pack_read_res_bytes(const uint8_t *p_res_path_ptr, uint32_t p_res_path_len, uint8_t *p_dst_ptr, uint32_t p_dst_cap) {
	PackedData *pd = PackedData::get_singleton();
	if (!pd || !p_res_path_ptr || p_res_path_len == 0) {
		return -1;
	}
	const String res_path = utf8_bytes_to_string(p_res_path_ptr, p_res_path_len);
	if (!pd->has_path(res_path)) {
		return -2;
	}
	const int64_t sz = pd->get_size(res_path.simplify_path().trim_prefix("res://"));
	if (sz < 0) {
		return -3;
	}
	if (p_dst_ptr == nullptr && p_dst_cap == 0) {
		return static_cast<int32_t>(sz);
	}
	if (static_cast<uint64_t>(sz) > static_cast<uint64_t>(p_dst_cap)) {
		return -4;
	}
	Ref<FileAccess> f = pd->try_open_path(res_path);
	if (f.is_null()) {
		return -5;
	}
	const uint64_t got = f->get_buffer(p_dst_ptr, static_cast<uint64_t>(sz));
	f->close();
	return static_cast<int32_t>(got);
}

} // extern "C"
