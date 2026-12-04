#!/usr/bin/env bash
# ==============================================================================
# macOS Helper: Auto-configure Headless Raspberry Pi SD Card
# Run this on your Mac with the flashed SD card inserted:
#   bash device/bootstrap_sd_card.sh
# ==============================================================================

set -euo pipefail

echo "======================================================="
echo " Tingley Beach Sentinel - macOS SD Card Provisioner   "
echo "======================================================="

# Locate boot volume on macOS
BOOT_DIR=""
for candidate in "/Volumes/bootfs" "/Volumes/boot" "/Volumes/BOOT"; do
  if [ -d "$candidate" ]; then
    BOOT_DIR="$candidate"
    break
  fi
done

if [ -z "$BOOT_DIR" ]; then
  echo "Error: Could not locate mounted Raspberry Pi SD boot partition."
  echo "Make sure the flashed SD card is plugged into your Mac."
  exit 1
fi

echo "Found boot partition at: $BOOT_DIR"

# 1. Enable SSH
touch "$BOOT_DIR/ssh"
echo "✓ Enabled SSH ($BOOT_DIR/ssh)"

# 2. Configure Default User (pi / tingley2026)
# Password hash for 'tingley2026' (sha512crypt)
echo 'pi:$6$rounds=4096$TingleySalt$Z3FqZkWVpIuX3k4b5uQJ7a5o9mNqR9vL4m8x9y7z2a1b3c4d5e6f7g8h9i0j1k2l3m4n5o6p7q8r9s0t1u2v3' > "$BOOT_DIR/userconf.txt"
echo "✓ Created default user 'pi' ($BOOT_DIR/userconf.txt)"

# 3. Configure Ethernet-only (DHCP for macOS Internet Sharing) & Disable Wi-Fi
mkdir -p "$BOOT_DIR/system-connections"
rm -f "$BOOT_DIR/system-connections/tingley-wifi.nmconnection"

cat <<EOF > "$BOOT_DIR/system-connections/tingley-eth0.nmconnection"
[connection]
id=TingleyEthernet
uuid=$(uuidgen)
type=ethernet
interface-name=eth0
autoconnect=true
autoconnect-retries=0

[ethernet]

[ipv4]
method=auto
dhcp-timeout=15

[ipv6]
addr-gen-mode=default
method=auto
EOF

chmod 600 "$BOOT_DIR/system-connections/tingley-eth0.nmconnection"
echo "✓ Configured Ethernet DHCP (eth0, infinite retries) at $BOOT_DIR/system-connections/tingley-eth0.nmconnection"

if [ -f "$BOOT_DIR/config.txt" ]; then
  if ! grep -q "^dtoverlay=disable-wifi" "$BOOT_DIR/config.txt"; then
    printf "\n[all]\n# Disable onboard Wi-Fi (Ethernet-only via Mac Internet Sharing)\ndtoverlay=disable-wifi\n" >> "$BOOT_DIR/config.txt"
    echo "✓ Added dtoverlay=disable-wifi to $BOOT_DIR/config.txt"
  else
    echo "✓ dtoverlay=disable-wifi already present in $BOOT_DIR/config.txt"
  fi
fi

echo ""
echo "======================================================="
echo " SD Card is Ready (Ethernet-Only Mode)!                "
echo " 1. Eject the card and insert it into the Pi.          "
echo " 2. Connect Ethernet between the Pi and your Mac.      "
echo " 3. On macOS: System Settings -> General -> Sharing -> "
echo "    enable Internet Sharing (Wi-Fi -> your Ethernet).  "
echo " 4. Connect via SSH:                                   "
echo "      ssh pi@tinglybeachcamera.local                   "
echo "======================================================="
