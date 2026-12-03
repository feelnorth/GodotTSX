def can_build(env, platform):
    return platform == "web" and not env["dlink_enabled"]


def configure(env):
    pass
