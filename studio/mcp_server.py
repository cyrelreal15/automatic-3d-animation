"""The studio as a local MCP server, for Claude Code or any MCP client. It cannot approve or render a film."""
import json
from pathlib import Path
from mcp.server.mcpserver import MCPServer
from . import project
from .__main__ import dryrun, options, quality

ROOT = Path(__file__).resolve().parent.parent
app = MCPServer('animation-studio')


def folder(p):
    """Only project folders inside this repository."""
    q = (ROOT / p).resolve()
    if not q.is_relative_to(ROOT) or not (q / 'project.json').exists():
        raise ValueError('give a project folder inside the studio, such as examples/kitchen-secret')
    return project.load(q)


@app.tool()
def list_options() -> str:
    """Every place, prop, action, emotion, outfit, camera move, sound and free voice."""
    return json.dumps(options(), default=str)


@app.tool()
def outline(minutes: float) -> str:
    """Beat sheet with times, word budgets and shot counts for a film of this length."""
    from .story import outline as f
    return json.dumps(f(minutes))


@app.tool()
def check(project_folder: str) -> str:
    """Find mistakes in a project and advise on hook, pace and variety."""
    from .story import lint
    d = folder(project_folder)
    try:
        return json.dumps(lint(project.validate(d)))
    except project.ProjectError as e:
        return json.dumps(dict(ok=False, problems=e.problems))


@app.tool()
def measure_quality(project_folder: str) -> str:
    """Measure hands, feet, props, framing, lip sync and continuity in every shot."""
    return json.dumps(quality(folder(project_folder)))


@app.tool()
def make_voices(project_folder: str) -> str:
    """Speak missing lines with the free voices and take in clips from voices/incoming."""
    from .voice import make
    return json.dumps(make(folder(project_folder), log=lambda *_: None))


@app.tool()
def draw_still(project_folder: str, shot: str, at: float = .5) -> str:
    """Draw one picture of a shot, from 0 (start) to 1 (end)."""
    from .render import still
    d = folder(project_folder)
    return json.dumps(still(d, project.compile_all(d), [(shot, at)], Path(d['_dir']) / 'stills'))


@app.tool()
def dry_run(project_folder: str) -> str:
    """The whole workflow without creating a video."""
    return json.dumps(dryrun(folder(project_folder)), default=str)


if __name__ == '__main__':
    app.run()
