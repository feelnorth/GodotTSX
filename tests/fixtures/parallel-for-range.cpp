#include <algorithm>
#include <atomic>
#include <cassert>
#include <climits>
#include <cstdint>
#include <cstdio>
#include <thread>
#include <utility>
#include <vector>

struct GodotTSXAotHostApi {};
struct GodotTSXAotValue { uint32_t tag = 0; double num = 0; };
using GodotTSXAotDispatchFn = int (*)(uint32_t, int32_t, const GodotTSXAotValue *,
                                      GodotTSXAotValue *, const GodotTSXAotHostApi *);

struct WorkerThreadPool {
  using GroupID = int;
  static inline WorkerThreadPool *instance = nullptr;
  static inline int lookups = 0;
  static WorkerThreadPool *get_singleton() { ++lookups; return instance; }
  int submits = 0;
  int waits = 0;
  std::thread worker;
  GroupID add_native_group_task(void (*fn)(void *, uint32_t), void *data, int chunks, int lanes, bool priority) {
    assert(lanes == std::min(chunks, 16) && priority);
    ++submits;
    worker = std::thread([=]() {
      for (int i = chunks - 1; i >= 0; --i) fn(data, static_cast<uint32_t>(i));
    });
    return 1;
  }
  void wait_for_group_task_completion(GroupID id) { assert(id == 1); worker.join(); ++waits; }
};

#include "parallel-range-under-test.inc"

static std::thread::id caller;
static std::vector<std::pair<int32_t, int32_t>> ranges;
static bool expect_worker;
static bool fail_first;
static int offset;
static int base_count;
static GodotTSXAotHostApi host;

static int observe(uint32_t slot, int32_t argc, const GodotTSXAotValue *args,
                   GodotTSXAotValue *, const GodotTSXAotHostApi *api) {
  assert((caller != std::this_thread::get_id()) == expect_worker);
  assert(slot == 7 && api == &host && argc == base_count + 2);
  assert(args[offset].tag == 1 && args[offset + 1].tag == 1);
  for (int i = 0; i < base_count; ++i) {
    auto &value = args[i < offset ? i : i + 2];
    assert(value.tag == 9 && value.num == i + 10);
  }
  ranges.emplace_back(int32_t(args[offset].num), int32_t(args[offset + 1].num));
  return fail_first ? 1 : 0;
}

static void run(int32_t n, int32_t grain, bool pool_available, bool should_fork, bool fail) {
  WorkerThreadPool pool;
  WorkerThreadPool::instance = pool_available ? &pool : nullptr;
  WorkerThreadPool::lookups = 0;
  expect_worker = should_fork;
  fail_first = fail;
  ranges.clear();
  std::vector<GodotTSXAotValue> base(base_count);
  for (int i = 0; i < base_count; ++i) base[i] = {9, double(i + 10)};
  ParallelAotGroupContext group;
  group.dispatch = observe;
  group.host_api = &host;
  group.slot_id = 7;
  group.range_offset = offset;
  group.total_count = n;
  group.grain_size = grain;
  group.base_args = base.data();
  group.base_argc = base_count;
  dispatch_parallel_aot_group(group);
  assert(pool.submits == int(should_fork) && pool.waits == pool.submits);
  if (n < 32768 || n <= grain) assert(WorkerThreadPool::lookups == 0);
  assert(group.any_failed.load() == fail);
  if (fail) { assert(ranges.size() == 1); return; }
  std::sort(ranges.begin(), ranges.end());
  int64_t begin = 0;
  for (auto range : ranges) {
    assert(range.first == begin);
    begin = std::min<int64_t>(n, begin + grain);
    assert(range.second == begin);
  }
  assert(begin == n);
}

int main() {
  caller = std::this_thread::get_id();
  for (int count : {0, 1, 18}) {
    base_count = count;
    offset = count / 2;
    for (bool fail : {false, true}) {
      run(65, 64, true, false, fail);
      run(16384, 1024, true, false, fail);
      run(32767, 2048, true, false, fail);
      run(32768, 2048, true, true, fail);
      run(32769, 2049, true, true, fail);
      run(65536, 4096, false, false, fail);
      run(INT32_MAX, INT32_MAX, true, false, fail);
      run(INT32_MAX, INT32_MAX - 1, true, true, fail);
    }
  }
  std::puts("48 parallelFor cases passed (thread, chunks, first error, synchronous join)");
}
