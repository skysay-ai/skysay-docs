"""Read a Skysay workspace or check country coverage with OpenAI Agents SDK."""
import argparse
import asyncio
import os

from agents import Agent, Runner, set_tracing_disabled
from agents.mcp import MCPServerStreamableHttp, create_static_tool_filter

MCP_URL = 'https://api.skysay.ai/mcp'


def show_coverage(payload):
    rows = (payload or {}).get('coverage', [])
    if len(rows) != 1:
        raise RuntimeError('Expected one country in the coverage response.')
    row = rows[0]
    types = [t for t in row['number_types'] if t != 'manual_review']
    if not types:
        print('No number types confirmed for this country. Check the country name or request a review.')
        return
    print(f"{row['country_name']} — country coverage")
    print('Number types:', ', '.join(t.replace('_', ' ') for t in types))
    for label, field in [('Incoming calls', 'inbound_voice'), ('Outgoing calls', 'outbound_voice'),
                         ('Incoming SMS', 'inbound_sms'), ('Outgoing SMS', 'outbound_sms')]:
        print(f"{label}: {row[field + '_label']}")
    print('Check the specific number type before ordering.')


async def main(*, country=None, ask_model=False):
    set_tracing_disabled(True)
    coverage = country is not None
    tool = 'get_coverage' if coverage else 'account_overview'
    params = {
        'url': MCP_URL if coverage else MCP_URL + '/read-only',
        'headers': {'Authorization': f"Bearer {os.environ['SKYSAY_API_KEY']}"},
        'timeout': 15,
    }
    async with MCPServerStreamableHttp(
        name='skysay', params=params, max_retry_attempts=0,
        tool_filter=create_static_tool_filter(allowed_tool_names=[tool]),
    ) as server:
        if [item.name for item in await server.list_tools()] != [tool]:
            raise RuntimeError(f'Expected {tool}; check the endpoint and credential permissions.')
        result = await server.call_tool(tool, {'countries': [country]} if coverage else {})
        if result.is_error:
            scope = 'coverage:read' if coverage else 'account:read'
            raise RuntimeError(f'Read failed; check the request and that your workspace key has {scope}.')
        if coverage:
            show_coverage(result.structured_content)
            return
        print('Connected: account_overview succeeded. No phone action was performed.')
        if ask_model:
            agent = Agent(name='Workspace reader',
                instructions='Use account_overview to confirm the workspace is accessible. Do not repeat private account details.',
                mcp_servers=[server])
            response = await Runner.run(agent, 'Confirm that my Skysay workspace is accessible.', max_turns=3)
            print(response.final_output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--country', type=str.strip, metavar='NAME',
                       help='Look up one English country name; needs coverage:read.')
    modes.add_argument('--ask-model', action='store_true',
                       help='Optional workspace read with an OpenAI model; charges may apply.')
    args = parser.parse_args()
    if args.country == '':
        parser.error('--country needs a country name')
    asyncio.run(main(country=args.country, ask_model=args.ask_model))
