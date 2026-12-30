#pragma once

#include "core/io/file_access.h"
#include "core/io/file_access_pack.h"
#include "core/string/ustring.h"

#include <cstdint>

class PackSourceHostDisk : public PackSource {
	int32_t host_handle = 0;
	uint64_t host_file_size = 0;
	String host_path;

public:
	virtual bool try_open_pack(const String &p_path, bool p_replace_files, uint64_t p_offset) override;
	virtual Ref<FileAccess> get_file(const String &p_path, PackedData::PackedFile *p_file) override;
	void close_host_handle();
	~PackSourceHostDisk() override;
};

extern "C" {
uint32_t godottsx_pack_capabilities();
uint32_t godottsx_pack_mount_layered(const uint8_t *p_path_ptr, uint32_t p_path_len, int32_t p_priority, int32_t p_replace_files);
uint32_t godottsx_pack_mount_host_disk(const uint8_t *p_host_path_ptr, uint32_t p_host_path_len, int32_t p_priority, int32_t p_replace_files);
int32_t godottsx_pack_unmount(uint32_t p_pack_id, int32_t p_force);
int32_t godottsx_pack_active_open_files(uint32_t p_pack_id);
uint32_t godottsx_pack_mounted_count();
int32_t godottsx_pack_has_res_path(const uint8_t *p_res_path_ptr, uint32_t p_res_path_len);
int32_t godottsx_pack_read_res_bytes(const uint8_t *p_res_path_ptr, uint32_t p_res_path_len, uint8_t *p_dst_ptr, uint32_t p_dst_cap);
}
