extends Node

const COUNTS = [32, 64, 65, 128, 256, 1024, 4096, 8192, 16384, 32767, 32768, 32769, 49152, 65536, 131072, 262144]

func _ready():
	call_deferred("run")

func run():
	var rows := []
	for count in COUNTS:
		for kernel in [0, 1]:
			var repeats: int = clampi(262144 / count, 12, 175)
			# One native range, identical ranges called serially, native default, SDK default.
			var grains := [count, -1, -2, 0]
			var samples := {}
			for grain in grains:
				samples[grain] = []
			for sample in range(8):
				var order := grains.duplicate()
				if sample % 2: order.reverse()
				for grain in order:
					$Work.call("reset")
					var start := Time.get_ticks_usec()
					var slot = $Work.call("batch", count, grain, repeats, kernel)
					var elapsed := Time.get_ticks_usec() - start
					var chunk: int = grain if grain > 0 else maxi(64, (count + 15) / 16)
					var expected: int = repeats * (count if kernel == 1 else (count + chunk - 1) / chunk)
					if slot == null or $Work.call("check", count) != expected:
						push_error("Incorrect native output for count=%s grain=%s kernel=%s" % [count, grain, kernel])
						get_tree().quit(1)
						return
					if sample > 0: samples[grain].append(elapsed)
			for grain in grains:
				rows.append({"n": count, "grain": grain, "kernel": kernel, "repeat": repeats, "us": samples[grain]})
	var output := FileAccess.open(OS.get_environment("P9_RESULT"), FileAccess.WRITE)
	output.store_string(JSON.stringify(rows))
	output.close()
	get_tree().quit(0)
