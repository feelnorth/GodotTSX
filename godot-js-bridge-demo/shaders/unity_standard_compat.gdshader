shader_type spatial;
render_mode ambient_light_disabled, cull_disabled;

uniform vec4 unity_albedo_color : source_color = vec4(1.0, 1.0, 1.0, 1.0);
uniform sampler2D unity_albedo_texture : source_color;
uniform bool unity_use_texture = false;
uniform vec4 unity_ambient_color : source_color = vec4(0.2, 0.2, 0.2, 1.0);
uniform float unity_ambient_scale = 0.7843137;
uniform vec4 unity_direct_curve = vec4(0.46846845, 0.28506617, 1.3478163, -1.1004021);
uniform float unity_direct_angle_base_power = 1.45;
uniform float unity_direct_angle_albedo_power = 2.6;
uniform float unity_direct_output_scale = 0.34;
uniform float unity_direct_ambient_lift = 0.7;

vec3 linear_to_srgb(vec3 color) {
	return pow(max(color, vec3(0.0)), vec3(1.0 / 2.2));
}

vec3 srgb_to_linear(vec3 color) {
	return pow(max(color, vec3(0.0)), vec3(2.2));
}

void fragment() {
	vec4 texel = unity_use_texture ? texture(unity_albedo_texture, UV) : vec4(1.0);
	vec4 albedo = unity_albedo_color * texel;
	ALBEDO = albedo.rgb;
	ALPHA = albedo.a;
	EMISSION = albedo.rgb * unity_ambient_color.rgb * unity_ambient_scale;
}

void light() {
	float ndotl = abs(dot(NORMAL, LIGHT));
	vec3 albedo_srgb = linear_to_srgb(ALBEDO);
	vec3 unity_front_srgb = clamp(
		vec3(unity_direct_curve.x)
			+ unity_direct_curve.y * albedo_srgb
			+ unity_direct_curve.z * albedo_srgb * albedo_srgb
			+ unity_direct_curve.w * albedo_srgb * albedo_srgb * albedo_srgb,
		vec3(0.0),
		vec3(1.0)
	);
	vec3 angle_power = vec3(unity_direct_angle_base_power) + unity_direct_angle_albedo_power * (vec3(1.0) - albedo_srgb);
	vec3 unity_direct_srgb = unity_front_srgb * pow(vec3(ndotl), angle_power);
	vec3 unity_ambient_lift = ALBEDO * unity_ambient_color.rgb * unity_ambient_scale * unity_direct_ambient_lift * ndotl;
	SPECULAR_LIGHT += (srgb_to_linear(unity_direct_srgb) * unity_direct_output_scale + unity_ambient_lift) * LIGHT_COLOR * ATTENUATION;
}
