import importlib
import json
import sys

# Safely import the MCAP library
try:
    mcap_reader = importlib.import_module("mcap.reader")
    mcap_writer = importlib.import_module("mcap.writer")
    make_reader = mcap_reader.make_reader
    Writer = mcap_writer.Writer
except (ImportError, AttributeError):
    mcap = importlib.import_module("mcap")
    make_reader = mcap.make_reader
    Writer = mcap.Writer

def slice_mcap(config_path):
    # 1. Load the JSON configuration exported from Foxglove
    with open(config_path, 'r') as f:
        config = json.load(f)

    input_file = config['input_mcap']
    output_file = config['output_mcap']
    windows = config['slice_windows']

    print(f"Opening {input_file}...")
    print(f"Extracting {len(windows)} annotated windows...")

    messages_kept = 0

    with open(input_file, "rb") as f_in, open(output_file, "wb") as f_out:
        reader = make_reader(f_in)
        writer = Writer(f_out)
        
        # THE FIX: This writes the "Magic Bytes" handshake that Foxglove needs!
        writer.start()

        # We must track old IDs to new IDs so we don't duplicate topics
        schema_mapping = {}
        channel_mapping = {}

        # Iterate through every message in the original file
        for schema, channel, message in reader.iter_messages():
            keep_message = False

            # Check if this message falls inside ANY of our exported time windows
            for window in windows:
                if channel.topic == window['target_topic']:
                    if window['start_time_ns'] <= message.log_time <= window['end_time_ns']:
                        keep_message = True
                        break 

            if keep_message:
                messages_kept += 1
                
                # If we haven't seen this schema yet, register it and save the new ID
                if schema.id not in schema_mapping:
                    new_schema_id = writer.register_schema(
                        name=schema.name,
                        encoding=schema.encoding,
                        data=schema.data
                    )
                    schema_mapping[schema.id] = new_schema_id

                # If we haven't seen this channel yet, register it and save the new ID
                if channel.id not in channel_mapping:
                    new_channel_id = writer.register_channel(
                        topic=channel.topic,
                        message_encoding=channel.message_encoding,
                        schema_id=schema_mapping[schema.id]
                    )
                    channel_mapping[channel.id] = new_channel_id

                # Write the exact data chunk into the new file using the NEW mapped IDs
                writer.add_message(
                    channel_id=channel_mapping[channel.id],
                    log_time=message.log_time,
                    data=message.data,
                    publish_time=message.publish_time
                )

        # Finish the file properly
        writer.finish()
        
    print(f"Success! Extracted {messages_kept} messages.")
    print(f"Sliced data saved to {output_file}.")
    
    if messages_kept == 0:
        print("\nWARNING: 0 messages were extracted. Make sure your topics and timestamps match!")
    else:
        print("You can now open this new file in Foxglove Studio.")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python slice_mcap.py <path_to_exported_json>")
    else:
        slice_mcap(sys.argv[1])